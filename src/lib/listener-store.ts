import { openDB } from "idb";
import type { DownloadRecord, ListenerEpisodeState, Reaction } from "@/types/podcast";

const DB_NAME = "dc-podcast-listener-v1";
const DB_VERSION = 1;
const AUDIO_CACHE = "dc-podcast-audio-v1";

function db() {
  return openDB(DB_NAME, DB_VERSION, {
    upgrade(database) {
      if (!database.objectStoreNames.contains("episodeState")) database.createObjectStore("episodeState", { keyPath: "episodeId" });
      if (!database.objectStoreNames.contains("downloads")) database.createObjectStore("downloads", { keyPath: "episodeId" });
      if (!database.objectStoreNames.contains("preferences")) database.createObjectStore("preferences");
    },
  });
}

export async function getEpisodeStates(): Promise<ListenerEpisodeState[]> {
  return (await db()).getAll("episodeState");
}

export async function saveProgress(episodeId: string, progress: number, duration: number) {
  const database = await db();
  const previous = (await database.get("episodeState", episodeId)) as ListenerEpisodeState | undefined;
  await database.put("episodeState", {
    episodeId,
    progress,
    completed: duration > 0 && progress / duration >= 0.95,
    reaction: previous?.reaction ?? null,
    lastPlayedAt: new Date().toISOString(),
  } satisfies ListenerEpisodeState);
}

export async function setReaction(episodeId: string, reaction: Reaction) {
  const database = await db();
  const previous = (await database.get("episodeState", episodeId)) as ListenerEpisodeState | undefined;
  await database.put("episodeState", {
    episodeId,
    progress: previous?.progress ?? 0,
    completed: previous?.completed ?? false,
    reaction,
    lastPlayedAt: previous?.lastPlayedAt ?? new Date().toISOString(),
  } satisfies ListenerEpisodeState);
}

export async function getPreference<T>(key: string, fallback: T): Promise<T> {
  const value = await (await db()).get("preferences", key);
  return (value as T | undefined) ?? fallback;
}

export async function setPreference<T>(key: string, value: T) {
  await (await db()).put("preferences", value, key);
}

export async function getDownloads(): Promise<DownloadRecord[]> {
  return (await db()).getAll("downloads");
}

export async function downloadEpisode(
  input: Pick<DownloadRecord, "episodeId" | "audioUrl" | "title">,
  signal?: AbortSignal,
  onProgress?: (value: number) => void,
): Promise<DownloadRecord> {
  const existing = await (await db()).get("downloads", input.episodeId);
  if (existing) return existing as DownloadRecord;
  const response = await fetch(input.audioUrl, { signal, mode: "cors" });
  if (!response.ok) throw new Error(`Download failed (${response.status})`);
  const total = Number(response.headers.get("content-length")) || 0;
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Streaming downloads are unavailable in this browser.");
  const chunks: ArrayBuffer[] = [];
  let received = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) as ArrayBuffer);
    received += value.byteLength;
    onProgress?.(total ? Math.round((received / total) * 100) : 0);
  }
  const blob = new Blob(chunks, { type: response.headers.get("content-type") ?? "audio/mpeg" });
  const cache = await caches.open(AUDIO_CACHE);
  await cache.put(new Request(input.audioUrl), new Response(blob, { headers: { "Content-Type": blob.type } }));
  const record: DownloadRecord = { ...input, downloadedAt: new Date().toISOString(), size: blob.size, status: "complete" };
  await (await db()).put("downloads", record);
  onProgress?.(100);
  return record;
}

export async function removeDownload(episodeId: string, audioUrl: string) {
  await (await caches.open(AUDIO_CACHE)).delete(new Request(audioUrl));
  await (await db()).delete("downloads", episodeId);
}

export async function getPlayableUrl(audioUrl: string): Promise<{ url: string; revoke: boolean }> {
  const cached = await (await caches.open(AUDIO_CACHE)).match(new Request(audioUrl));
  if (!cached) return { url: audioUrl, revoke: false };
  return { url: URL.createObjectURL(await cached.blob()), revoke: true };
}
