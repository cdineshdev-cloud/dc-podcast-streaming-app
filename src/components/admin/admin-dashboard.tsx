"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, BarChart3, CloudUpload, Edit3, FileAudio, FolderTree, Headphones, LayoutDashboard, Loader2, LogOut, Plus, Save, Trash2 } from "lucide-react";
import type { Category, Episode, Playlist, Podcast, PublicationStatus } from "@/types/podcast";

type Entity = "category" | "podcast" | "playlist" | "episode";
type EntityItem = (Category | Podcast | Playlist | Episode) & { id: string };
interface AdminData { category: Category[]; podcast: Podcast[]; playlist: Playlist[]; episode: Episode[] }
const emptyData: AdminData = { category: [], podcast: [], playlist: [], episode: [] };

async function cloudinaryUpload(file: File, kind: "audio" | "image", progress: (value: number) => void) {
  const signatureResponse = await fetch("/api/admin/upload-signature", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, filename: file.name }) });
  const signature = await signatureResponse.json();
  if (!signatureResponse.ok) throw new Error(signature.error ?? "Could not authorize upload.");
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

function cleanItem(item: EntityItem) {
  return Object.fromEntries(Object.entries(item).filter(([key]) => (key !== "id" && !key.endsWith("At")) || key === "publishedAt").filter(([, value]) => value !== undefined));
}

export function AdminDashboard({ email }: { email: string }) {
  const [data, setData] = useState<AdminData>(emptyData);
  const [entity, setEntity] = useState<Entity>("episode");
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

  const stats = useMemo(() => ({
    podcasts: data.podcast.length,
    playlists: data.playlist.length,
    episodes: data.episode.length,
    published: data.episode.filter((item) => item.status === "published").length,
    drafts: data.episode.filter((item) => item.status === "draft").length,
    duration: Math.round(data.episode.reduce((sum, item) => sum + (item.duration || 0), 0) / 60),
  }), [data]);

  async function saveContent(payload: { action: "create" | "update" | "delete"; entity: Entity; id?: string; data?: Record<string, unknown> }) {
    const response = await fetch("/api/admin/content", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? "Operation failed.");
    await load();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setMessage(""); setUploadProgress(0);
    try {
      const form = new FormData(event.currentTarget);
      const status = (form.get("status") || "draft") as PublicationStatus;
      const common = { title: String(form.get("title") || ""), description: String(form.get("description") || ""), order: Number(form.get("order") || 0), status };
      let payload: Record<string, unknown>;
      if (entity === "category") payload = { name: common.title, description: common.description, order: common.order, status };
      else {
        let coverUrl = String(form.get("coverUrl") || "");
        const cover = form.get("coverFile");
        if (cover instanceof File && cover.size) coverUrl = String((await cloudinaryUpload(cover, "image", setUploadProgress)).secure_url || "");
        if (entity === "podcast") payload = { ...common, categoryId: String(form.get("categoryId")), coverUrl, accent: String(form.get("accent") || "linear-gradient(135deg,#22c55e,#064e3b)"), playlistCount: Number(form.get("playlistCount") || 0), episodeCount: Number(form.get("episodeCount") || 0) };
        else if (entity === "playlist") payload = { ...common, podcastId: String(form.get("podcastId")), coverUrl, accent: String(form.get("accent") || "linear-gradient(135deg,#06b6d4,#164e63)"), episodeCount: Number(form.get("episodeCount") || 0) };
        else {
          let audioUrl = String(form.get("audioUrl") || "");
          let publicId = String(form.get("cloudinaryPublicId") || "");
          let duration = Number(form.get("duration") || 0);
          let fileSize = Number(form.get("fileSize") || 0);
          let format = String(form.get("format") || "mp3");
          const audio = form.get("audioFile");
          if (audio instanceof File && audio.size) {
            const upload = await cloudinaryUpload(audio, "audio", setUploadProgress);
            audioUrl = String(upload.secure_url || ""); publicId = String(upload.public_id || ""); duration = Number(upload.duration || 0); fileSize = Number(upload.bytes || audio.size); format = String(upload.format || audio.type.split("/")[1] || "audio");
          }
          payload = { ...common, podcastId: String(form.get("podcastId")), playlistId: String(form.get("playlistId")), coverUrl, audioUrl, cloudinaryPublicId: publicId, duration, fileSize, format, episodeNumber: Number(form.get("episodeNumber") || 1), publishedAt: String(form.get("publishedAt") || new Date().toISOString()) };
        }
      }
      await saveContent({ action: editing ? "update" : "create", entity, id: editing?.id, data: payload });
      setMessage(editing ? "Changes saved." : "Content created."); setEditing(null); event.currentTarget.reset();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Save failed."); }
    finally { setBusy(false); setUploadProgress(0); }
  }

  async function remove(item: EntityItem) {
    if (!window.confirm(`Delete ${"title" in item ? item.title : item.name}? This cannot be undone.`)) return;
    try { await saveContent({ action: "delete", entity, id: item.id }); setMessage("Deleted."); } catch (error) { setMessage(error instanceof Error ? error.message : "Delete failed."); }
  }

  async function toggleStatus(item: EntityItem) {
    try { await saveContent({ action: "update", entity, id: item.id, data: { ...cleanItem(item), status: item.status === "published" ? "draft" : "published" } }); } catch (error) { setMessage(error instanceof Error ? error.message : "Update failed."); }
  }

  async function logout() { await fetch("/api/auth/session", { method: "DELETE" }); window.location.reload(); }

  const items = data[entity];
  return (
    <div className="admin-shell">
      <aside className="admin-sidebar"><Link className="brand" href="/"><span><Headphones /></span><strong>DC Podcasts</strong></Link><nav><a href="#overview"><LayoutDashboard /> Overview</a><a href="#editor"><Plus /> Create content</a><a href="#library"><FolderTree /> Content library</a></nav><div><small>{email}</small><button onClick={() => void logout()}><LogOut /> Sign out</button></div></aside>
      <main className="admin-main"><header><div><span className="eyebrow">Secure workspace</span><h1>Podcast Admin</h1></div><Link href="/"><ArrowLeft /> Listener app</Link></header>
        <section id="overview" className="admin-section"><div className="admin-section-title"><BarChart3 /><div><h2>Overview</h2><p>Live content and upload health.</p></div></div><div className="stat-grid"><article><span>Podcasts</span><strong>{stats.podcasts}</strong></article><article><span>Playlists</span><strong>{stats.playlists}</strong></article><article><span>Episodes</span><strong>{stats.episodes}</strong></article><article><span>Published</span><strong>{stats.published}</strong></article><article><span>Drafts</span><strong>{stats.drafts}</strong></article><article><span>Total minutes</span><strong>{stats.duration}</strong></article></div></section>
        <section id="editor" className="admin-section"><div className="admin-section-title"><CloudUpload /><div><h2>{editing ? "Edit" : "Create"} content</h2><p>Audio and cover files upload directly to Cloudinary with a short-lived server signature.</p></div></div><div className="entity-tabs">{(["category","podcast","playlist","episode"] as Entity[]).map((value) => <button key={value} className={entity === value ? "active" : ""} onClick={() => { setEntity(value); setEditing(null); }}>{value}</button>)}</div><form className="admin-form" onSubmit={(event) => void submit(event)} key={`${entity}-${editing?.id ?? "new"}`}>
          {entity === "category" ? null : entity === "podcast" ? <label>Category<select name="categoryId" defaultValue={(editing as Podcast | null)?.categoryId} required>{data.category.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label> : <label>Podcast<select name="podcastId" defaultValue={(editing as Playlist | Episode | null)?.podcastId} required>{data.podcast.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>}
          {entity === "episode" ? <label>Playlist<select name="playlistId" defaultValue={(editing as Episode | null)?.playlistId} required>{data.playlist.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label> : null}
          <label>{entity === "category" ? "Name" : "Title"}<input name="title" defaultValue={editing ? ("title" in editing ? editing.title : editing.name) : ""} maxLength={180} required /></label>
          <label className="wide">Description<textarea name="description" defaultValue={editing?.description} maxLength={500} required /></label>
          {entity !== "category" ? <><label>Cover URL<input name="coverUrl" type="url" defaultValue={(editing as Podcast | Playlist | Episode | null)?.coverUrl} /></label><label>Or upload cover<input name="coverFile" type="file" accept="image/jpeg,image/png,image/webp,image/avif" /></label></> : null}
          {entity === "podcast" || entity === "playlist" ? <label>Card gradient<input name="accent" defaultValue={(editing as Podcast | Playlist | null)?.accent} /></label> : null}
          {entity === "episode" ? <><label className="wide"><FileAudio /> Audio file<input name="audioFile" type="file" accept="audio/mpeg,audio/mp4,audio/aac,audio/wav,audio/ogg" required={!editing} /></label><input name="audioUrl" type="hidden" defaultValue={(editing as Episode | null)?.audioUrl} /><input name="cloudinaryPublicId" type="hidden" defaultValue={(editing as Episode | null)?.cloudinaryPublicId} /><input name="duration" type="hidden" defaultValue={(editing as Episode | null)?.duration} /><input name="fileSize" type="hidden" defaultValue={(editing as Episode | null)?.fileSize} /><input name="format" type="hidden" defaultValue={(editing as Episode | null)?.format} /><label>Episode number<input name="episodeNumber" type="number" min="1" defaultValue={(editing as Episode | null)?.episodeNumber ?? 1} required /></label><label>Publish date<input name="publishedAt" type="datetime-local" defaultValue={(editing as Episode | null)?.publishedAt?.slice(0,16) ?? new Date().toISOString().slice(0,16)} required /></label></> : null}
          <label>Order<input name="order" type="number" min="0" defaultValue={editing?.order ?? items.length + 1} required /></label><label>Status<select name="status" defaultValue={editing?.status ?? "draft"}><option value="draft">Draft</option><option value="published">Published</option></select></label>
          {uploadProgress ? <div className="upload-meter wide"><span style={{ width: `${uploadProgress}%` }} /><strong>{uploadProgress}% uploaded</strong></div> : null}<div className="form-actions wide"><button className="admin-primary" disabled={busy}>{busy ? <Loader2 className="spin" /> : <Save />} {busy ? "Saving…" : editing ? "Save changes" : `Create ${entity}`}</button>{editing ? <button type="button" onClick={() => setEditing(null)}>Cancel</button> : null}</div>{message ? <p className="form-message wide" role="status">{message}</p> : null}
        </form></section>
        <section id="library" className="admin-section"><div className="admin-section-title"><FolderTree /><div><h2>Content library</h2><p>Edit, publish, unpublish or safely delete content.</p></div></div><div className="entity-tabs">{(["category","podcast","playlist","episode"] as Entity[]).map((value) => <button key={value} className={entity === value ? "active" : ""} onClick={() => setEntity(value)}>{value} ({data[value].length})</button>)}</div><div className="admin-list">{items.map((item) => <article key={item.id}><div><strong>{"title" in item ? item.title : item.name}</strong><span>{item.description}</span></div><em className={item.status}>{item.status}</em><button onClick={() => void toggleStatus(item)}>{item.status === "published" ? "Unpublish" : "Publish"}</button><button onClick={() => { setEditing(item); document.getElementById("editor")?.scrollIntoView(); }} aria-label="Edit"><Edit3 /></button><button className="danger" onClick={() => void remove(item)} aria-label="Delete"><Trash2 /></button></article>)}</div></section>
      </main>
    </div>
  );
}
