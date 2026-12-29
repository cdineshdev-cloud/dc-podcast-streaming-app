"use client";

import "./pod-admin.css";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, Edit3, FileAudio, FolderTree, Headphones, Loader2, LogOut, Plus, Save, ShieldCheck, Trash2 } from "lucide-react";
import { YoutubeVisibilitySetting } from "./youtube-visibility-setting";
import { SavedYoutubeSetting } from "./saved-youtube-setting";
import { ThemePicker } from "@/components/public/theme-picker";
import { relayMaxAudioBytes } from "@/lib/b2-audio-chunks";
import { audioType } from "@/lib/b2-audio-format";
import { uploadCloudinaryForm } from "@/lib/admin-upload-watchdog";
import { requestUploadJson, uploadB2Relay } from "@/lib/admin-upload-request";
import { AdminContentError, mutateAdminContent, readAdminCatalog } from "@/lib/admin-content-request";
import { sortPlaylistItems } from "@/lib/playlist-order";
import { authorizeYoutubeUpload, uploadYoutubeUnlisted, type YoutubeUploadSession } from "@/lib/youtube-admin-upload";
import { assertYoutubeFile, prepareYoutubeVideo } from "@/lib/youtube-audio-video";
import { youtubeWatchUrl } from "@/lib/youtube-link";
import type { Category, Episode, Playlist, Podcast, PublicationStatus } from "@/types/podcast";

type Entity = "category" | "playlist" | "episode";
type AudioProvider = "b2" | "cloudinary";
type MediaProvider = AudioProvider | "youtube";
interface PreparedYoutube {source:File; title:string; description:string; video?:File; session?:YoutubeUploadSession; id?:string; duration?:number;}
type EntityItem = Category | Playlist | Episode;
type Feedback = { text: string; error?: boolean };
interface AdminData { category: Category[]; podcast: Podcast[]; playlist: Playlist[]; episode: Episode[] }
const emptyData: AdminData = { category: [], podcast: [], playlist: [], episode: [] };

function itemLabel(item: EntityItem): string {
  return "name" in item ? item.name : item.title;
}

async function mediaUpload(file: File, kind: "audio" | "image", progress: (value: number) => void, audioProvider?: AudioProvider): Promise<Record<string, unknown>> {
  const signature = await requestUploadJson("/api/admin/upload-signature", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, filename: file.name, ...(kind === "audio" ? { size: file.size, provider: audioProvider ?? "b2" } : {}) }) }, "signature");
  if (signature.provider === "b2-relay" && kind === "audio") return uploadB2Relay(file, progress, readAudioDuration);
  // No provider request on an incomplete authorization response.
  if (typeof signature.cloudName !== "string" || !signature.cloudName.trim() ||
      signature.resourceType !== (kind === "audio" ? "video" : "image") ||
      typeof signature.signature !== "string" || !signature.signature ||
      typeof signature.apiKey !== "string" || !signature.apiKey ||
      typeof signature.folder !== "string" || !signature.folder ||
      typeof signature.public_id !== "string" || !signature.public_id ||
      typeof signature.timestamp !== "number" || !Number.isFinite(signature.timestamp) ||
      typeof signature.overwrite !== "boolean" || typeof signature.unique_filename !== "boolean") {
    throw Error("Upload authorization response was incomplete. No media upload was started for this authorization request. Your selected file and details are kept.");
  }
  const form = new FormData();
  for (const key of ["timestamp", "folder", "public_id", "overwrite", "unique_filename", "signature", "apiKey"] as const) form.append(key === "apiKey" ? "api_key" : key, String(signature[key]));
  form.append("file", file);
  return uploadCloudinaryForm(`https://api.cloudinary.com/v1_1/${signature.cloudName}/${signature.resourceType}/upload`, form, progress);
}

function readAudioDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const media = new Audio();
    const timer = window.setTimeout(() => finish(0), 3500);
    function finish(duration: number) {
      window.clearTimeout(timer);
      media.onloadedmetadata = null;
      media.onerror = null;
      media.removeAttribute("src");
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(duration) && duration > 0 ? duration : 0);
    }
    media.onloadedmetadata = () => finish(media.duration);
    media.onerror = () => finish(0);
    media.preload = "metadata";
    media.src = url;
  });
}

function cleanItem(item: EntityItem) {
  return Object.fromEntries(Object.entries(item).filter(([key]) => (key !== "id" && !key.endsWith("At")) || key === "publishedAt").filter(([, value]) => value !== undefined));
}

export function AdminDashboard({ email }: { email: string }) {
  const [data, setData] = useState<AdminData>(emptyData);
  const [entity, setEntity] = useState<Entity>("playlist");
  const [listPlaylistId, setListPlaylistId] = useState("");
  const [reordering, setReordering] = useState(false);
  const [editing, setEditing] = useState<EntityItem | null>(null);
  const [deleting, setDeleting] = useState<{ item: EntityItem; entity: Entity } | null>(null);
  const deleteDialog = useRef<HTMLDialogElement>(null);
  const deleteTrigger = useRef<HTMLButtonElement | null>(null);
  const deleteCancel = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [libraryFeedback, setLibraryFeedback] = useState<Feedback | null>(null);
  const [catalogState, setCatalogState] = useState<"loading" | "ready" | "error">("loading");
  const [catalogError, setCatalogError] = useState("Couldn’t load content.");
  const [refreshRequired, setRefreshRequired] = useState(false);
  const loadGeneration = useRef(0);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadPhase, setUploadPhase] = useState<"cover" | "audio" | "encode" | "youtube" | "save" | null>(null);
  const inFlight = useRef(false);
  const [mediaProvider, setMediaProvider] = useState<MediaProvider>("b2");
  const [youtubeConnected,setYoutubeConnected]=useState(false);
  const [youtubeConnecting,setYoutubeConnecting]=useState(false);
  const youtubeToken=useRef<string|null>(null);
  const youtubePrepared=useRef<PreparedYoutube|null>(null);
  const youtubeAbort=useRef<AbortController|null>(null);
  const [pendingYoutubeId,setPendingYoutubeId]=useState<string|null>(null);
  const [hasYoutubeSession,setHasYoutubeSession]=useState(false);
  useEffect(()=>()=>youtubeAbort.current?.abort(),[]);
  async function connectYoutube(){
    if(youtubeConnecting)return;
    setYoutubeConnecting(true);setFeedback(null);
    try{youtubeToken.current=await authorizeYoutubeUpload(email);setYoutubeConnected(true);}
    catch(error){youtubeToken.current=null;setYoutubeConnected(false);setFeedback({error:true,text:error instanceof Error?error.message:"Could not connect YouTube."});}
    finally{setYoutubeConnecting(false);}
  }
  function resetYoutubeDraft(){
    youtubePrepared.current=null;setPendingYoutubeId(null);setHasYoutubeSession(false);
  }
  function abandonYoutubeDraft(){
    if(youtubePrepared.current?.session||youtubePrepared.current?.id) {
      setFeedback({text:"The uploaded or partially uploaded video stays in YouTube Studio. Check Studio before uploading it again."});
    }
    resetYoutubeDraft();
  }
  const titleInput = useRef<HTMLInputElement>(null);
  const editingId = editing?.id;

  const load = useCallback(async (signal?: AbortSignal) => {
    const generation = ++loadGeneration.current;
    try {
      const latest = await readAdminCatalog(signal) as unknown as AdminData;
      if (signal?.aborted || generation !== loadGeneration.current) return false;
      setData(latest);
      setRefreshRequired(false);
      setCatalogState("ready");
      return true;
    } catch (error) {
      if (!signal?.aborted && generation === loadGeneration.current) {
        if (error instanceof AdminContentError && error.kind === "session") setRefreshRequired(true);
        setCatalogError(error instanceof Error ? error.message : "Couldn’t load content.");
        setCatalogState("error");
      }
      return false;
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => { if (!controller.signal.aborted) return load(controller.signal); });
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    if (editingId) titleInput.current?.focus({ preventScroll: true });
  }, [editingId]);

  function selectEntity(value: Entity) {
    setEntity(value); setEditing(null); setFeedback(null); setLibraryFeedback(null); setMediaProvider("b2"); abandonYoutubeDraft();
  }

  function reportMutationFailure(error: unknown) {
    if (error instanceof AdminContentError && (error.kind === "ambiguous" || error.kind === "session")) {
      // Do not allow a stale catalog to drive a second mutation. Only an
      // explicit successful read unlocks operations; it never replays them.
      ++loadGeneration.current;
      setRefreshRequired(true);
      setCatalogError(error.kind === "session" ? error.message : "Content may have changed. Refresh the library and check the result before trying again.");
      setCatalogState("error");
    }
  }

  async function saveContent(payload: { action: "create" | "update" | "delete"; entity: Entity; id?: string; data?: Record<string, unknown> }) {
    await mutateAdminContent("POST", payload);
  }
  async function refreshAfterCommit() {
    setCatalogState("loading");
    if (await load()) return "";
    setRefreshRequired(true);
    return " The change was confirmed, but the library could not be refreshed. Refresh the library to continue.";
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    if (inFlight.current || refreshRequired) return;
    inFlight.current = true;
    setBusy(true); setFeedback(null); setUploadProgress(0);
    try {
      const form = new FormData(formElement);
      if (entity === "category") {
        const name = String(form.get("name") || "").trim();
        if (!name) throw new Error("Enter a category name.");
        const rawOrder = String(form.get("order") || "").trim();
        const parsedOrder = rawOrder === "" ? (editing?.order ?? Math.max(0, ...data.category.map((c) => c.order)) + 1) : Number(rawOrder);
        if (!Number.isFinite(parsedOrder)) throw new Error("Enter a valid order number.");
        const categoryPayload: Record<string, unknown> = {
          name,
          description: String(form.get("description") || "").trim() || name,
          order: parsedOrder,
          status: (form.get("status") || "draft") as PublicationStatus,
        };
        setUploadPhase("save");
        await saveContent({ action: (editing ? "update" : "create") as "create" | "update", entity: "category", id: editing?.id, data: categoryPayload });
        const success = editing ? "Changes saved." : "Content created.";
        setEditing(null); formElement.reset(); setUploadPhase(null); resetYoutubeDraft(); setMediaProvider("b2");
        setFeedback({ text: success });
        setFeedback({ text: success + await refreshAfterCommit() });
        return;
      }
      const title = String(form.get("title") || "").trim();
      if (!title) throw new Error("Enter a title.");
      const selectedPlaylist = data.playlist.find((playlist) => playlist.id === String(form.get("playlistId") || ""));
      if (entity === "episode" && !selectedPlaylist) throw new Error("Create or select a playlist first.");
      const priorEpisode = entity === "episode" ? editing as Episode | null : null;
      const siblingEpisodes = data.episode.filter((item) => item.playlistId === selectedPlaylist?.id);
      const nextOrder = Math.max(0, ...(entity === "episode" ? siblingEpisodes : data.playlist).map((item) => item.order)) + 1;
      const common = { title, description: String(form.get("description") || "").trim() || title, order: editing?.order ?? nextOrder, status: (form.get("status") || "draft") as PublicationStatus };
      const audio = formElement.querySelector<HTMLInputElement>('input[name="audioFile"]')?.files?.[0] ?? form.get("audioFile");
      const hasAudio = audio instanceof File && audio.size > 0;
      const audioProvider:MediaProvider = form.get("audioProvider") === "youtube" ? "youtube" : form.get("audioProvider") === "cloudinary" ? "cloudinary" : "b2";
      if (entity === "episode" && !hasAudio && !priorEpisode?.audioUrl && !priorEpisode?.youtubeVideoId) throw new Error("Choose an audio file.");
      if (entity === "episode" && hasAudio && audioProvider === "youtube") {
        assertYoutubeFile(audio);
        if(title.length>100)throw Error("YouTube titles must be 100 characters or less.");
        if(form.get("youtubeRights")!=="on"||form.get("youtubeAudience")!=="on") throw Error("Confirm that you can upload this content as Unlisted and that it is not made for kids.");
        if(!youtubeToken.current&&!youtubePrepared.current?.id)throw Error("Connect YouTube first to authorize the upload.");
        const staged=youtubePrepared.current;
        if(staged && (staged.source!==audio || staged.title!==title || staged.description!==common.description)) {
          if(staged.session||staged.id)throw Error("An upload already exists for the previous file or title. Finish saving it or discard the upload draft after checking YouTube Studio.");
          resetYoutubeDraft();
        }
      }
      // Validate a proposed B2 replacement before transferring a cover or
      // requesting any upload authorization. Keep the server checks too.
      if (entity === "episode" && hasAudio && audioProvider === "b2") {
        if (!audioType(audio.name)) throw new Error("Backblaze B2 supports MP3, M4A, AAC, OGG, OPUS, WAV, FLAC and WEBM audio files. Choose a supported file or select Cloudinary.");
        if (audio.size > relayMaxAudioBytes) throw new Error("Backblaze B2 accepts audio files up to 24 MB. Choose a smaller file or select Cloudinary.");
      }
      let coverUrl = editing && "coverUrl" in editing ? editing.coverUrl || "" : "";
      const cover = form.get("coverFile");
      if (cover instanceof File && cover.size) {
        setUploadPhase("cover");
        coverUrl = String((await mediaUpload(cover, "image", setUploadProgress)).secure_url || "");
      }
      let payload: Record<string, unknown>;
      if (entity === "playlist") {
        const previous = editing as Playlist | null;
        payload = { ...common, categoryId: String(form.get("categoryId") || "").trim(), availability: String(form.get("availability") || "online-offline"), playlistDate: String(form.get("playlistDate") || ""), podcastId: previous?.podcastId ?? data.podcast[0]?.id ?? "podcast-library", coverUrl, episodeCount: previous?.episodeCount ?? 0, ...(previous?.accent ? { accent: previous.accent } : {}) };
      } else {
        let audioUrl = priorEpisode?.audioUrl || "";
        let youtubeId = priorEpisode?.youtubeVideoId;
        let publicId = priorEpisode?.cloudinaryPublicId || "";
        let b2AudioKey = priorEpisode?.b2AudioKey;
        let duration = priorEpisode?.duration || 0;
        let fileSize = priorEpisode?.fileSize || 0;
        let format = priorEpisode?.format || "mp3";
        if (hasAudio && audioProvider === "youtube") {
          const abort=new AbortController(); youtubeAbort.current=abort;
          try {
            const prepared=youtubePrepared.current??{source:audio,title,description:common.description};
            youtubePrepared.current=prepared;
            if(!prepared.id){
              if(!prepared.video){
                setUploadPhase("encode");setUploadProgress(0);
                prepared.video=await prepareYoutubeVideo(audio,title,cover instanceof File&&cover.size?cover:undefined,abort.signal,setUploadProgress);
                prepared.duration=await readAudioDuration(audio)||await readAudioDuration(prepared.video);
              }
              abort.signal.throwIfAborted();
              setUploadPhase("youtube");setUploadProgress(0);
              prepared.id=await uploadYoutubeUnlisted({file:prepared.video,title,description:common.description,token:youtubeToken.current!,signal:abort.signal,progress:setUploadProgress,session:prepared.session,onSession:session=>{prepared.session=session;setHasYoutubeSession(true);}});
            }
            youtubeId=prepared.id;setPendingYoutubeId(youtubeId??null);
            audioUrl="";publicId="";b2AudioKey=undefined;duration=prepared.duration??0;fileSize=prepared.video?.size??audio.size;format="youtube";
          } catch(error) {
            if(error instanceof Error&&/authorization expired|did not authorize/i.test(error.message)){youtubeToken.current=null;setYoutubeConnected(false);}
            if(abort.signal.aborted)throw Error("Upload stopped. If a YouTube upload was started, retry this draft to resume; check Studio before discarding.");
            throw error;
          } finally {youtubeAbort.current=null;}
        } else if (hasAudio) {
          youtubeId=undefined;
          setUploadPhase("audio"); setUploadProgress(0);
          const upload = await mediaUpload(audio, "audio", setUploadProgress, audioProvider==="cloudinary"?"cloudinary":"b2");
          b2AudioKey = typeof upload.b2AudioKey === "string" ? upload.b2AudioKey : undefined;
          audioUrl = String(upload.secure_url || ""); publicId = String(upload.public_id || ""); duration = Number(upload.duration || 0); fileSize = Number(upload.bytes || audio.size); format = String(upload.format || audio.type.split("/")[1] || "audio");
        }
        if (!audioUrl && !youtubeId) throw new Error("Choose an audio file.");
        payload = { ...common, podcastId: selectedPlaylist!.podcastId, playlistId: selectedPlaylist!.id, coverUrl, audioUrl, ...(youtubeId ? {youtubeVideoId:youtubeId} : {}), ...(b2AudioKey ? { b2AudioKey } : {}), cloudinaryPublicId: publicId, duration, fileSize, format, episodeNumber: priorEpisode?.episodeNumber ?? Math.max(0, ...siblingEpisodes.map((item) => item.episodeNumber)) + 1, publishedAt: priorEpisode?.publishedAt || new Date().toISOString() };
      }
      setUploadPhase("save");
      const savePayload = { action: (editing ? "update" : "create") as "create" | "update", entity, id: editing?.id, data: payload }; const retryDelayMs = process.env.NODE_ENV === "test" ? 10 : 4000; const maxYoutubeWaitRetries = 20; for (let attempt = 0; ; attempt++) { try { await saveContent(savePayload); break; } catch (saveError) { const isProcessing = saveError instanceof Error && /YouTube has not confirmed an embeddable Unlisted video yet/i.test(saveError.message); if (!isProcessing || attempt >= maxYoutubeWaitRetries) throw saveError; setFeedback({ text: `Uploaded to YouTube. Waiting for YouTube processing (${attempt + 1}/${maxYoutubeWaitRetries})…` }); await new Promise((resolve) => window.setTimeout(resolve, retryDelayMs)); } }
      // A confirmed mutation is not a failed save if its follow-up read stalls.
      const success = editing ? "Changes saved." : "Content created.";
      setEditing(null); formElement.reset(); setUploadPhase(null); resetYoutubeDraft();setMediaProvider("b2");
      setFeedback({ text: success });
      setFeedback({ text: success + await refreshAfterCommit() });
    } catch (error) { reportMutationFailure(error); setFeedback({ text: error instanceof Error ? error.message : "Save failed.", error: true }); }
    finally { inFlight.current = false; setBusy(false); setUploadProgress(0); setUploadPhase(null); }
  }

  async function remove() {
    if (!deleting || inFlight.current || refreshRequired) return;
    const target = deleting;
    deleteDialog.current?.close();
    setDeleting(null);
    inFlight.current = true; setBusy(true); setLibraryFeedback(null);
    try { await saveContent({ action: "delete", entity: target.entity, id: target.item.id }); setLibraryFeedback({ text: "Deleted." + await refreshAfterCommit() }); }
    catch (error) { reportMutationFailure(error); setLibraryFeedback({ text: error instanceof Error ? error.message : "Delete failed.", error: true }); }
    finally { inFlight.current = false; setBusy(false); }
  }

  function requestDelete(item: EntityItem, trigger: HTMLButtonElement) {
    if (inFlight.current || busy || reordering || refreshRequired) return;
    deleteTrigger.current = trigger;
    setDeleting({ item, entity });
  }

  useEffect(() => {
    const dialog = deleteDialog.current;
    if (deleting && dialog && !dialog.open) {
      dialog.showModal();
      deleteCancel.current?.focus();
    }
  }, [deleting]);

  function dismissDelete() {
    setDeleting(null);
    deleteTrigger.current?.focus();
    deleteTrigger.current = null;
  }

  async function toggleStatus(item: EntityItem) {
    if (inFlight.current || refreshRequired) return;
    inFlight.current = true; setBusy(true); setLibraryFeedback(null);
    try {
      const publish = item.status !== "published";
      await saveContent({ action: "update", entity, id: item.id, data: { ...cleanItem(item), status: publish ? "published" : "draft" } });
      setLibraryFeedback({ text: (publish ? "Published." : "Moved to drafts.") + await refreshAfterCommit() });
    } catch (error) { reportMutationFailure(error); setLibraryFeedback({ text: error instanceof Error ? error.message : "Update failed.", error: true }); }
    finally { inFlight.current = false; setBusy(false); }
  }

  async function movePlaylistCategory(item: Playlist, categoryId: string) {
    if (inFlight.current || refreshRequired) return;
    inFlight.current = true; setBusy(true); setLibraryFeedback(null);
    try {
      const payload: Record<string, unknown> = {
        podcastId: item.podcastId,
        categoryId,
        title: item.title,
        description: item.description,
        coverUrl: item.coverUrl,
        playlistDate: item.playlistDate,
        availability: item.availability,
        order: item.order,
        status: item.status,
        episodeCount: item.episodeCount,
        ...(item.accent ? { accent: item.accent } : {}),
      };
      await saveContent({ action: "update", entity: "playlist", id: item.id, data: payload });
      const targetName = data.category.find((c) => c.id === categoryId)?.name ?? "Uncategorized (Japanese default)";
      setLibraryFeedback({ text: `Moved "${item.title}" to ${targetName}.` + await refreshAfterCommit() });
    } catch (error) {
      reportMutationFailure(error);
      setLibraryFeedback({ text: error instanceof Error ? error.message : "Could not update category.", error: true });
    } finally {
      inFlight.current = false; setBusy(false);
    }
  }

  async function assignUncategorizedToJapanese() {
    if (inFlight.current || refreshRequired) return;
    const missing = data.playlist.filter((p) => !p.categoryId || !data.category.some((c) => c.id === p.categoryId));
    if (!missing.length) return;
    inFlight.current = true; setBusy(true); setLibraryFeedback(null);
    try {
      let japanese = data.category.find((c) => c.name.trim().toLowerCase() === "japanese");
      if (!japanese) {
        const nextOrder = Math.max(0, ...data.category.map((c) => c.order)) + 1;
        await saveContent({
          action: "create",
          entity: "category",
          data: { name: "Japanese", description: "Japanese podcasts and playlists", order: nextOrder, status: "published" },
        });
        const latest = await readAdminCatalog() as unknown as AdminData;
        setData(latest);
        japanese = latest.category.find((c) => c.name.trim().toLowerCase() === "japanese");
        if (!japanese) throw new Error('Could not find the newly created "Japanese" category.');
      }
      for (const playlist of missing) {
        await saveContent({
          action: "update",
          entity: "playlist",
          id: playlist.id,
          data: {
            podcastId: playlist.podcastId,
            categoryId: japanese.id,
            title: playlist.title,
            description: playlist.description,
            coverUrl: playlist.coverUrl,
            playlistDate: playlist.playlistDate,
            availability: playlist.availability,
            order: playlist.order,
            status: playlist.status,
            episodeCount: playlist.episodeCount,
            ...(playlist.accent ? { accent: playlist.accent } : {}),
          },
        });
      }
      setLibraryFeedback({
        text: `Assigned ${missing.length} playlist${missing.length === 1 ? "" : "s"} to "Japanese".` + await refreshAfterCommit(),
      });
    } catch (error) {
      reportMutationFailure(error);
      setLibraryFeedback({ text: error instanceof Error ? error.message : "Could not assign playlists.", error: true });
    } finally {
      inFlight.current = false; setBusy(false);
    }
  }

  async function logout() { await fetch("/api/auth/session", { method: "DELETE" }); window.location.reload(); }

  async function reorder(id: string, direction: "up" | "down") {
    if (inFlight.current || refreshRequired || !activePlaylistId) return;
    inFlight.current = true; setReordering(true); setLibraryFeedback(null);
    try {
      await mutateAdminContent("PATCH", { episodeId: id, playlistId: activePlaylistId, direction });
      setLibraryFeedback({ text: "Song order saved." + await refreshAfterCommit() });
    } catch (error) {
      reportMutationFailure(error);
      setLibraryFeedback({ text: error instanceof Error ? error.message : "Couldn't change the order.", error: true });
    } finally {
      inFlight.current = false; setReordering(false);
    }
  }

  const japaneseCategory = data.category.find((c) => c.name.trim().toLowerCase() === "japanese");
  const uncategorizedPlaylists = data.playlist.filter((p) => !p.categoryId || !data.category.some((c) => c.id === p.categoryId));
  const activePlaylistId = data.playlist.some((item) => item.id === listPlaylistId) ? listPlaylistId : data.playlist[0]?.id ?? "";
  const items: EntityItem[] = entity === "category"
    ? [...data.category].sort((a, b) => a.order - b.order)
    : entity === "playlist"
      ? data.playlist
      : sortPlaylistItems(data.episode.filter((item) => item.playlistId === activePlaylistId));
  return (
    <div className="admin-shell">
      {/* Full document navigation is intentional so leaving /admin drops admin's strict CSP and loads the listener CSP */}
     {/* eslint-disable @next/next/no-html-link-for-pages */}
      <aside className="admin-sidebar" aria-label="Administration navigation"><a className="brand" href="/"><span><Headphones /></span><strong>Pod <small>Admin</small></strong></a><nav aria-label="Content sections"><a href="#editor"><Plus /> Add content</a><a href="#library"><FolderTree /> Content library</a></nav><div><small>{email}</small><button onClick={() => void logout()}><LogOut /> Sign out</button></div></aside>
      <main className="admin-main"><header><div><span className="eyebrow admin-secure-badge"><ShieldCheck aria-hidden="true" /> Secure workspace</span><h1>Pod Admin</h1></div><div className="admin-header-actions"><ThemePicker /><a href="/" aria-label="Listener app"><ArrowLeft aria-hidden="true" /> Listener app</a><button type="button" className="mobile-admin-signout" onClick={() => void logout()} aria-label="Sign out"><LogOut /></button></div></header>
     {/* eslint-enable @next/next/no-html-link-for-pages */}
        <YoutubeVisibilitySetting />
        <SavedYoutubeSetting />
        <section id="editor" className="admin-section" aria-labelledby="admin-editor-title">
          <div className="admin-section-title"><span className="admin-section-icon"><Plus aria-hidden="true" /></span><div><h2 id="admin-editor-title">{editing ? `Edit ${entity}` : `Add ${entity}`}</h2><p>{editing ? "Update details or replace audio." : "Choose content type, add details, and save when ready."}</p></div></div>
          <div className="entity-tabs">{(["category", "playlist", "episode"] as const).map((value) => (
            <button type="button" key={value} className={entity === value ? "active" : ""} aria-pressed={entity === value} disabled={busy || reordering} onClick={() => selectEntity(value)}>{value === "category" ? "Categories" : value === "playlist" ? "Playlists" : "Episodes"}</button>
          ))}</div>
          <form onSubmit={(event) => void submit(event)} key={`${entity}-${editing?.id ?? "new"}`}>
          <fieldset className="admin-form" disabled={busy || reordering}>
          {entity === "category" ? <>
          <label className="wide">Name<input ref={titleInput} name="name" defaultValue={(editing as Category | null)?.name ?? ""} maxLength={100} required /></label>
          <label className="wide">Description<textarea name="description" defaultValue={(editing as Category | null)?.description ?? ""} maxLength={500} /></label>
          <label>Status<select name="status" defaultValue={editing?.status ?? "draft"}><option value="draft">Draft</option><option value="published">Published</option></select></label>
          <label>Order<input name="order" type="number" step="1" defaultValue={(editing as Category | null)?.order ?? Math.max(0, ...data.category.map((c) => c.order)) + 1} /></label>
          </> : <>
          {entity === "episode" ? <label className="wide">Playlist<select name="playlistId" defaultValue={(editing as Episode | null)?.playlistId ?? (entity === "episode" ? activePlaylistId : "")} required><option value="" disabled>Select a playlist</option>{data.playlist.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label> : null}
          <label className="wide">Title<input ref={titleInput} name="title" defaultValue={editing && "title" in editing ? editing.title : ""} maxLength={entity === "playlist" ? 140 : 180} required /></label>
          {entity === "episode" ? <label className="wide"><span><FileAudio aria-hidden="true" /> {mediaProvider==="youtube" ? (editing?"Replace audio or video (optional)":"Audio or video file") : editing ? "Replace audio file (optional)" : "Audio file"}</span><input name="audioFile" type="file" accept={mediaProvider==="youtube"?"audio/*,video/*":"audio/*"} aria-describedby="audio-storage-hint" required={!editing} /></label> : null}
          {entity === "episode" ? <label>Audio storage<select name="audioProvider" aria-describedby="audio-storage-hint" value={mediaProvider} onChange={event=>{if(hasYoutubeSession||pendingYoutubeId){setFeedback({error:true,text:"Finish saving or discard the current YouTube upload draft before changing storage."});return;}setMediaProvider(event.target.value as MediaProvider);}}><option value="b2">Backblaze B2 (recommended)</option><option value="cloudinary">Cloudinary</option><option value="youtube">YouTube (Unlisted video)</option></select></label> : null}
          {entity === "episode" ? <p id="audio-storage-hint" className="admin-field-hint wide">{mediaProvider==="youtube"?"Audio is converted on this device into a video; a supplied cover or Pod’s default artwork is used. Keep this page open. Anyone with the Unlisted link can watch.": "Choose storage for this upload. B2 accepts up to 24 MB. Cover images use Cloudinary."}</p> : null}
          {entity==="episode"&&mediaProvider==="youtube"&&<div className="wide youtube-admin-upload">
            <button type="button" disabled={youtubeConnecting} onClick={()=>void connectYoutube()}>{youtubeConnecting?"Connecting…":youtubeConnected?"Reconnect YouTube":"Connect YouTube"}</button>
            {youtubeConnected&&<p role="status">YouTube upload authorized for this session.</p>}
            <label><input type="checkbox" name="youtubeRights"/> I own or have permission to upload this media and understand anyone with the Unlisted link can watch.</label>
            <label><input type="checkbox" name="youtubeAudience"/> This video is not made for kids.</label>
            {pendingYoutubeId&&<p role="status">Uploaded: <a href={youtubeWatchUrl(pendingYoutubeId)!} target="_blank" rel="noopener">Open video</a>. Retry Save if processing is not finished.</p>}
            {(pendingYoutubeId||hasYoutubeSession)&&<button type="button" onClick={abandonYoutubeDraft}>Discard upload draft</button>}
          </div>}
          {entity === "playlist" ? <label>Category<select name="categoryId" defaultValue={(editing as Playlist | null)?.categoryId ?? japaneseCategory?.id ?? ""}><option value="">Uncategorized (Japanese default)</option>{data.category.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label> : null}
          {entity === "playlist" ? <label>Availability<select name="availability" defaultValue={(editing as Playlist | null)?.availability ?? "online-offline"}><option value="online-offline">Online &amp; Offline</option><option value="online-only">Online Only</option><option value="offline-only">Offline Only</option></select></label> : null}
          {entity === "playlist" ? <label>Playlist date<input name="playlistDate" type="date" defaultValue={(editing as Playlist | null)?.playlistDate || new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })} /></label> : null}
          <label>Visibility<select name="status" defaultValue={editing?.status ?? "draft"}><option value="draft">Draft</option><option value="published">Published</option></select></label>
          <details className="wide"><summary>Optional details</summary><label>Description<textarea name="description" defaultValue={editing?.description} maxLength={500} /></label><label>Cover image<input name="coverFile" type="file" accept="image/jpeg,image/png,image/webp,image/avif" /></label></details>
          </>}
          <div className="form-actions wide"><button className="admin-primary" disabled={busy || youtubeConnecting || reordering || refreshRequired || (entity === "episode" && !data.playlist.length)}>{busy && uploadPhase ? <Loader2 className="spin" aria-hidden="true" /> : <Save aria-hidden="true" />} {busy && uploadPhase ? "Saving…" : editing ? "Save changes" : `Create ${entity}`}</button>{editing ? <button type="button" onClick={() => { setEditing(null); setFeedback(null); setMediaProvider("b2"); abandonYoutubeDraft(); }}>Cancel</button> : null}</div>
          </fieldset>
          {entity === "episode" && catalogState === "ready" && !data.playlist.length ? <p className="admin-field-hint">Create a playlist before adding audio.</p> : null}
          {uploadPhase === "cover" || uploadPhase === "audio" || uploadPhase === "encode" || uploadPhase === "youtube" ? (
            <div className="upload-meter" role="progressbar" aria-label={uploadPhase === "youtube" ? "YouTube upload" : uploadPhase === "encode" ? "Video conversion" : uploadPhase === "audio" ? "Audio upload" : "Cover upload"} aria-valuenow={uploadProgress}><span style={{ width: `${uploadProgress}%` }} /><strong>{uploadPhase === "youtube" ? "YouTube upload" : uploadPhase === "encode" ? "Converting audio to video" : uploadPhase === "audio" ? "Audio" : "Cover"} · {uploadProgress}%</strong></div>
          ) : uploadPhase === "save" ? <p className="admin-field-hint" role="status">Saving details…</p> : null}
          {(uploadPhase==="youtube"||uploadPhase==="encode")&&<button type="button" onClick={()=>youtubeAbort.current?.abort()}>Cancel upload</button>}
          {feedback ? <p className="form-message" role={feedback.error ? "alert" : "status"}>{feedback.text}</p> : null}
        </form></section>
        <section id="library" className="admin-section" aria-labelledby="admin-library-title"><div className="admin-section-title"><span className="admin-section-icon"><FolderTree aria-hidden="true" /></span><div><h2 id="admin-library-title">Content library</h2><p>Edit, publish, unpublish or safely delete content.</p></div></div><div className="entity-tabs">{(["category","playlist","episode"] as Entity[]).map((value) => <button key={value} className={entity === value ? "active" : ""} aria-pressed={entity === value} disabled={busy || reordering} onClick={() => selectEntity(value)}>{value === "category" ? "Categories" : value === "playlist" ? "Playlists" : "Episodes"} ({data[value].length})</button>)}</div>{entity === "episode" && data.playlist.length ? <label className="admin-list-filter">Playlist <select value={activePlaylistId} disabled={busy || reordering} onChange={(e) => { setListPlaylistId(e.target.value); setLibraryFeedback(null); }}>{data.playlist.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label> : null}
        {(entity === "category" || entity === "playlist") && catalogState === "ready" && uncategorizedPlaylists.length > 0 ? <div className="admin-migrate-banner"><span>{uncategorizedPlaylists.length} playlist{uncategorizedPlaylists.length === 1 ? " is" : "s are"} currently uncategorized.</span><button type="button" disabled={busy || reordering || refreshRequired} onClick={() => void assignUncategorizedToJapanese()}>{`Assign ${uncategorizedPlaylists.length} uncategorized playlist${uncategorizedPlaylists.length === 1 ? "" : "s"} to "Japanese"`}</button></div> : null}
        {catalogState === "loading" ? <p className="admin-field-hint" role="status">Loading content…</p> : null}
        {catalogState === "error" ? <div className="admin-load-error"><p role={refreshRequired && (feedback?.error || libraryFeedback?.error) ? "status" : "alert"}>{catalogError}</p><button type="button" disabled={busy || reordering} onClick={() => { setCatalogState("loading"); void load(); }}>{refreshRequired ? "Refresh library" : "Retry"}</button></div> : null}
        {catalogState === "ready" && !items.length ? <p className="admin-field-hint">{entity === "category" ? "No categories yet." : entity === "episode" ? "No episodes in this playlist yet." : "No playlists yet."}</p> : null}
        {libraryFeedback ? <p className="form-message" role={libraryFeedback.error ? "alert" : "status"}>{libraryFeedback.text}</p> : null}
        <div className="admin-list">{items.map((item, index) => {
          const label = itemLabel(item);
          const assignedPlaylistCount = entity === "category" ? data.playlist.filter((playlist) => playlist.categoryId === item.id).length : 0;
          return <article key={item.id}><div><strong>{label}</strong><span>{item.description}</span>{entity === "category" ? <span>{assignedPlaylistCount} playlist{assignedPlaylistCount === 1 ? "" : "s"}</span> : null}{"youtubeVideoId" in item&&item.youtubeVideoId?<a href={youtubeWatchUrl(item.youtubeVideoId)!} target="_blank" rel="noopener">YouTube video link</a>:null}{entity === "episode" ? <div className="episode-order-actions">
          <button type="button" aria-label={`Move ${label} up`} disabled={busy || reordering || refreshRequired || index === 0} onClick={() => void reorder(item.id, "up")}><ArrowUp /></button>
          <button type="button" aria-label={`Move ${label} down`} disabled={busy || reordering || refreshRequired || index === items.length - 1} onClick={() => void reorder(item.id, "down")}><ArrowDown /></button>
        </div> : null}</div>{entity === "playlist" ? <select className="admin-move-select" aria-label={`Category for ${(item as Playlist).title}`} value={(item as Playlist).categoryId ?? ""} disabled={busy || reordering || refreshRequired} onChange={(event) => void movePlaylistCategory(item as Playlist, event.target.value)}><option value="">Uncategorized (Japanese default)</option>{data.category.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select> : null}<em className={item.status}>{item.status}</em><button type="button" disabled={busy || reordering || refreshRequired} onClick={() => void toggleStatus(item)}>{item.status === "published" ? "Unpublish" : "Publish"}</button><button type="button" disabled={busy || reordering} onClick={() => { setEditing(item); setFeedback(null); abandonYoutubeDraft(); setMediaProvider(entity==="episode"&&"youtubeVideoId" in item && item.youtubeVideoId?"youtube":entity==="episode"&&"b2AudioKey" in item&&item.b2AudioKey?"b2":"cloudinary"); document.getElementById("editor")?.scrollIntoView(); }} aria-label={`Edit ${label}`}><Edit3 /></button><button type="button" disabled={busy || reordering || refreshRequired} className="danger" onClick={(event) => requestDelete(item, event.currentTarget)} aria-label={`Delete ${label}`}><Trash2 /></button></article>;
        })}</div></section>
      </main>
      <dialog ref={deleteDialog} className="admin-delete-dialog" aria-labelledby="admin-delete-title" aria-describedby="admin-delete-description" onClose={dismissDelete}>
        {deleting ? <>
          <span className="admin-delete-icon"><Trash2 aria-hidden="true" /></span>
          <h2 id="admin-delete-title">Delete {deleting.entity}?</h2>
          <p id="admin-delete-description"><strong>{itemLabel(deleting.item)}</strong> will be deleted. This cannot be undone. {"youtubeVideoId" in deleting.item && deleting.item.youtubeVideoId ? "Only the Pod entry is removed; the original video remains in YouTube Studio." : ""}</p>
          <div className="admin-delete-actions">
            <button type="button" ref={deleteCancel} onClick={() => deleteDialog.current?.close()}>Cancel</button>
            <button type="button" className="admin-delete-primary" onClick={() => void remove()}>Delete</button>
          </div>
        </> : null}
      </dialog>
    </div>
  );
}
