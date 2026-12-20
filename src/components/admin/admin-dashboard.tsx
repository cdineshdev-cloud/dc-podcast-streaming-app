"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, Edit3, FileAudio, FolderTree, Headphones, Loader2, LogOut, Plus, Save, Trash2 } from "lucide-react";
import { sortPlaylistItems } from "@/lib/playlist-order";
import type { Category, Episode, Playlist, Podcast, PublicationStatus } from "@/types/podcast";

type Entity = "playlist" | "episode";
type AudioProvider = "b2" | "cloudinary";
type EntityItem = Playlist | Episode;
interface AdminData { category: Category[]; podcast: Podcast[]; playlist: Playlist[]; episode: Episode[] }
const emptyData: AdminData = { category: [], podcast: [], playlist: [], episode: [] };

async function mediaUpload(file: File, kind: "audio" | "image", progress: (value: number) => void, audioProvider?: AudioProvider): Promise<Record<string, unknown>> {
  const signatureResponse = await fetch("/api/admin/upload-signature", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, filename: file.name, ...(kind === "audio" ? { size: file.size, provider: audioProvider ?? "b2" } : {}) }) });
  const signature = await signatureResponse.json();
  if (!signatureResponse.ok) throw new Error(signature.error ?? "Could not authorize upload.");
  if (signature.provider === "b2-relay") {
    const api = "/api/admin/audio-relay";
    const json = async (response: Response) => {
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? "Backblaze upload did not finish.");
      return result;
    };
    const start = await json(await fetch(`${api}?action=start`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ filename: file.name, size: file.size }) }));
    const job = encodeURIComponent(start.job);
    if (!Number.isSafeInteger(start.chunkBytes) || start.chunkBytes < 1) throw new Error("Invalid audio upload response.");
    try {
      for (let offset = 0, part = 0; offset < file.size; offset += start.chunkBytes, part++) {
        const end = Math.min(file.size, offset + start.chunkBytes);
        await json(await fetch(`${api}?action=chunk&job=${job}&part=${part}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file.slice(offset, end) }));
        progress(Math.min(95, Math.round(end / file.size * 95)));
      }
      const out = await json(await fetch(`${api}?action=finish&job=${job}`, { method: "POST" }));
      progress(100);
      return { b2AudioKey: out.key, secure_url: "/api/audio/pending", bytes: out.bytes, format: out.format, duration: await readAudioDuration(file) };
    } catch (error) {
      await fetch(`${api}?action=cancel&job=${job}`, { method: "POST" }).catch(() => undefined);
      throw error;
    }
  }
  const form = new FormData();
  for (const key of ["timestamp", "folder", "public_id", "overwrite", "unique_filename", "signature", "apiKey"] as const) form.append(key === "apiKey" ? "api_key" : key, String(signature[key]));
  form.append("file", file);
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `https://api.cloudinary.com/v1_1/${signature.cloudName}/${signature.resourceType}/upload`);
    xhr.upload.onprogress = (event) => progress(event.lengthComputable ? Math.round((event.loaded / event.total) * 100) : 1);
    xhr.onerror = () => reject(new Error("Upload failed. Check the connection and retry."));
    xhr.onload = () => {
      const payload = JSON.parse(xhr.responseText || "{}");
      if (xhr.status >= 200 && xhr.status < 300) resolve(payload); else reject(new Error(payload.error?.message ?? "Cloudinary upload failed."));
    };
    xhr.send(form);
  });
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
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [uploadProgress, setUploadProgress] = useState(0);

  const load = useCallback(async () => {
    const response = await fetch("/api/admin/content", { cache: "no-store" });
    if (response.ok) setData(await response.json());
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/admin/content", { cache: "no-store", signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((result) => { if (result) setData(result); })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  async function saveContent(payload: { action: "create" | "update" | "delete"; entity: Entity; id?: string; data?: Record<string, unknown> }) {
    const response = await fetch("/api/admin/content", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? "Operation failed.");
    await load();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    setBusy(true); setMessage(""); setUploadProgress(0);
    try {
      const form = new FormData(formElement);
      const title = String(form.get("title") || "").trim();
      if (!title) throw new Error("Enter a title.");
      const selectedPlaylist = data.playlist.find((playlist) => playlist.id === String(form.get("playlistId") || ""));
      if (entity === "episode" && !selectedPlaylist) throw new Error("Create or select a playlist first.");
      const priorEpisode = entity === "episode" ? editing as Episode | null : null;
      const siblingEpisodes = data.episode.filter((item) => item.playlistId === selectedPlaylist?.id);
      const nextOrder = Math.max(0, ...(entity === "episode" ? siblingEpisodes : data.playlist).map((item) => item.order)) + 1;
      const common = { title, description: String(form.get("description") || "").trim() || title, order: editing?.order ?? nextOrder, status: (form.get("status") || "draft") as PublicationStatus };
      let coverUrl = editing?.coverUrl || "";
      const cover = form.get("coverFile");
      if (cover instanceof File && cover.size) coverUrl = String((await mediaUpload(cover, "image", setUploadProgress)).secure_url || "");
      let payload: Record<string, unknown>;
      if (entity === "playlist") {
        const previous = editing as Playlist | null;
        payload = { ...common, playlistDate: String(form.get("playlistDate") || ""), podcastId: previous?.podcastId ?? data.podcast[0]?.id ?? "podcast-library", coverUrl, episodeCount: previous?.episodeCount ?? 0, ...(previous?.accent ? { accent: previous.accent } : {}) };
      } else {
        let audioUrl = priorEpisode?.audioUrl || "";
        let publicId = priorEpisode?.cloudinaryPublicId || "";
        let b2AudioKey = priorEpisode?.b2AudioKey;
        let duration = priorEpisode?.duration || 0;
        let fileSize = priorEpisode?.fileSize || 0;
        let format = priorEpisode?.format || "mp3";
        const audioProvider = String(form.get("audioProvider") || "b2") as AudioProvider;
        const audio = form.get("audioFile");
        if (audio instanceof File && audio.size) {
          const upload = await mediaUpload(audio, "audio", setUploadProgress, audioProvider);
          b2AudioKey = typeof upload.b2AudioKey === "string" ? upload.b2AudioKey : undefined;
          audioUrl = String(upload.secure_url || ""); publicId = String(upload.public_id || ""); duration = Number(upload.duration || 0); fileSize = Number(upload.bytes || audio.size); format = String(upload.format || audio.type.split("/")[1] || "audio");
        }
        if (!audioUrl) throw new Error("Choose an audio file.");
        payload = { ...common, podcastId: selectedPlaylist!.podcastId, playlistId: selectedPlaylist!.id, coverUrl, audioUrl, ...(b2AudioKey ? { b2AudioKey } : {}), cloudinaryPublicId: publicId, duration, fileSize, format, episodeNumber: priorEpisode?.episodeNumber ?? Math.max(0, ...siblingEpisodes.map((item) => item.episodeNumber)) + 1, publishedAt: priorEpisode?.publishedAt || new Date().toISOString() };
      }
      await saveContent({ action: editing ? "update" : "create", entity, id: editing?.id, data: payload });
      setMessage(editing ? "Changes saved." : "Content created."); setEditing(null); formElement.reset();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Save failed."); }
    finally { setBusy(false); setUploadProgress(0); }
  }

  async function remove(item: EntityItem) {
    if (!window.confirm(`Delete ${item.title}? This cannot be undone.`)) return;
    try { await saveContent({ action: "delete", entity, id: item.id }); setMessage("Deleted."); } catch (error) { setMessage(error instanceof Error ? error.message : "Delete failed."); }
  }

  async function toggleStatus(item: EntityItem) {
    try { await saveContent({ action: "update", entity, id: item.id, data: { ...cleanItem(item), status: item.status === "published" ? "draft" : "published" } }); } catch (error) { setMessage(error instanceof Error ? error.message : "Update failed."); }
  }

  async function logout() { await fetch("/api/auth/session", { method: "DELETE" }); window.location.reload(); }

  async function reorder(id: string, direction: "up" | "down") {
    if (reordering || !activePlaylistId) return;
    setReordering(true); setMessage("");
    try {
      const response = await fetch("/api/admin/content", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ episodeId: id, playlistId: activePlaylistId, direction }) });
      if (!response.ok) throw new Error("Couldn't change the order. Refresh and try again.");
      await load();
      setMessage("Song order saved.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Couldn't change the order.");
    } finally {
      setReordering(false);
    }
  }

  const activePlaylistId = data.playlist.some((item) => item.id === listPlaylistId) ? listPlaylistId : data.playlist[0]?.id ?? "";
  const items = entity === "playlist" ? data.playlist : sortPlaylistItems(data.episode.filter((item) => item.playlistId === activePlaylistId));
  return (
    <div className="admin-shell">
      <aside className="admin-sidebar"><Link className="brand" href="/"><span><Headphones /></span><strong>Pod</strong></Link><nav><a href="#editor"><Plus /> Add content</a><a href="#library"><FolderTree /> Content library</a></nav><div><small>{email}</small><button onClick={() => void logout()}><LogOut /> Sign out</button></div></aside>
      <main className="admin-main"><header><div><span className="eyebrow">Secure workspace</span><h1>Pod Admin</h1></div><div className="admin-header-actions"><Link href="/"><ArrowLeft /> Listener app</Link><button type="button" className="mobile-admin-signout" onClick={() => void logout()} aria-label="Sign out"><LogOut /></button></div></header>
        <section id="editor" className="admin-section">
          <div className="admin-section-title"><Plus /><div><h2>{editing ? `Edit ${entity}` : `Add ${entity}`}</h2></div></div>
          <div className="entity-tabs">{(["playlist", "episode"] as const).map((value) => (
            <button type="button" key={value} className={entity === value ? "active" : ""} aria-pressed={entity === value} onClick={() => { setEntity(value); setEditing(null); setMessage(""); }}>{value === "playlist" ? "Playlists" : "Episodes"}</button>
          ))}</div>
          <form className="admin-form" onSubmit={(event) => void submit(event)} key={`${entity}-${editing?.id ?? "new"}`}>
          {entity === "episode" ? <label className="wide">Playlist<select name="playlistId" defaultValue={(editing as Episode | null)?.playlistId ?? (entity === "episode" ? activePlaylistId : "")} required><option value="" disabled>Select a playlist</option>{data.playlist.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label> : null}
          <label className="wide">Title<input name="title" defaultValue={editing?.title ?? ""} maxLength={entity === "playlist" ? 140 : 180} required /></label>
          {entity === "episode" ? <label className="wide"><FileAudio /> Audio file<input name="audioFile" type="file" accept="audio/*" required={!editing} /></label> : null}
          {entity === "episode" ? <label>Audio storage<select name="audioProvider" defaultValue={editing ? (editing as Episode).b2AudioKey ? "b2" : "cloudinary" : "b2"}><option value="b2">Backblaze B2 (recommended)</option><option value="cloudinary">Cloudinary</option></select></label> : null}
          {entity === "playlist" ? <label>Playlist date<input name="playlistDate" type="date" defaultValue={(editing as Playlist | null)?.playlistDate || new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })} /></label> : null}
          <label>Visibility<select name="status" defaultValue={editing?.status ?? "draft"}><option value="draft">Draft</option><option value="published">Published</option></select></label>
          <details className="wide"><summary>Optional details</summary><label>Description<textarea name="description" defaultValue={editing?.description} maxLength={500} /></label><label>Cover image<input name="coverFile" type="file" accept="image/jpeg,image/png,image/webp,image/avif" /></label></details>
          {uploadProgress ? <div className="upload-meter wide"><span style={{ width: `${uploadProgress}%` }} /><strong>{uploadProgress}% uploaded</strong></div> : null}<div className="form-actions wide"><button className="admin-primary" disabled={busy}>{busy ? <Loader2 className="spin" /> : <Save />} {busy ? "Saving…" : editing ? "Save changes" : `Create ${entity}`}</button>{editing ? <button type="button" onClick={() => setEditing(null)}>Cancel</button> : null}</div>{message ? <p className="form-message wide" role="status">{message}</p> : null}
        </form></section>
        <section id="library" className="admin-section"><div className="admin-section-title"><FolderTree /><div><h2>Content library</h2><p>Edit, publish, unpublish or safely delete content.</p></div></div><div className="entity-tabs">{(["playlist","episode"] as Entity[]).map((value) => <button key={value} className={entity === value ? "active" : ""} aria-pressed={entity === value} onClick={() => { setEntity(value); setEditing(null); }}>{value} ({data[value].length})</button>)}</div>{entity === "episode" && data.playlist.length ? <label className="admin-list-filter">Playlist <select value={activePlaylistId} disabled={reordering} onChange={(e) => setListPlaylistId(e.target.value)}>{data.playlist.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label> : null}<div className="admin-list">{items.map((item, index) => <article key={item.id}><div><strong>{item.title}</strong><span>{item.description}</span>{entity === "episode" ? <div className="episode-order-actions">
          <button type="button" aria-label={`Move ${item.title} up`} disabled={reordering || index === 0} onClick={() => void reorder(item.id, "up")}><ArrowUp /></button>
          <button type="button" aria-label={`Move ${item.title} down`} disabled={reordering || index === items.length - 1} onClick={() => void reorder(item.id, "down")}><ArrowDown /></button>
        </div> : null}</div><em className={item.status}>{item.status}</em><button onClick={() => void toggleStatus(item)}>{item.status === "published" ? "Unpublish" : "Publish"}</button><button onClick={() => { setEditing(item); document.getElementById("editor")?.scrollIntoView(); }} aria-label="Edit"><Edit3 /></button><button className="danger" onClick={() => void remove(item)} aria-label="Delete"><Trash2 /></button></article>)}</div></section>
      </main>
    </div>
  );
}

