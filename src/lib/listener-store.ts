import { openDB } from "idb";
import type { DownloadRecord, ListenerEpisodeState, OfflinePlaylist, Reaction } from "@/types/podcast";

const DB_NAME = "dc-podcast-listener-v1";
const DB_VERSION = 1;
const AUDIO_CACHE = "dc-podcast-audio-v1";
const PLAYLIST_PREFIX = "offline-playlist:";

let dbConnection: ReturnType<typeof openDB> | undefined;
function db() {
  dbConnection ??= openDB(DB_NAME, DB_VERSION, {
    upgrade(database) {
      if (!database.objectStoreNames.contains("episodeState")) database.createObjectStore("episodeState", { keyPath: "episodeId" });
      if (!database.objectStoreNames.contains("downloads")) database.createObjectStore("downloads", { keyPath: "episodeId" });
      if (!database.objectStoreNames.contains("preferences")) database.createObjectStore("preferences");
    },
    blocking() {
      const connection = dbConnection;
      dbConnection = undefined;
      if (connection) void connection.then((database) => database.close()).catch(() => undefined);
    },
    terminated() { dbConnection = undefined; },
  }).catch((error) => {
    dbConnection = undefined;
    throw error;
  });
  return dbConnection;
}

export async function getEpisodeStates(): Promise<ListenerEpisodeState[]> {
  return (await db()).getAll("episodeState");
}

export async function getEpisodeState(episodeId: string): Promise<ListenerEpisodeState | undefined> {
  return (await db()).get("episodeState", episodeId);
}

export async function saveProgress(episodeId: string, progress: number, duration: number, ended = false) {
  const tx = (await db()).transaction("episodeState", "readwrite");
  const previous = await tx.store.get(episodeId) as ListenerEpisodeState | undefined;
  const completed = ended || (duration > 0 && progress >= duration);
  await tx.store.put({
    episodeId,
    progress,
    completed,
    reaction: previous?.reaction ?? null,
    lastPlayedAt: new Date().toISOString(),
  } satisfies ListenerEpisodeState);
  await tx.done;
  return completed;
}

export async function setReaction(episodeId: string, reaction: Reaction) {
  const tx = (await db()).transaction("episodeState", "readwrite");
  const previous = await tx.store.get(episodeId) as ListenerEpisodeState | undefined;
  await tx.store.put({
    episodeId,
    progress: previous?.progress ?? 0,
    completed: previous?.completed ?? false,
    reaction,
    lastPlayedAt: previous?.lastPlayedAt ?? new Date().toISOString(),
  } satisfies ListenerEpisodeState);
  await tx.done;
}

export async function getPreference<T>(key: string, fallback: T): Promise<T> {
  const value = await (await db()).get("preferences", key);
  return (value as T | undefined) ?? fallback;
}

export async function setPreference<T>(key: string, value: T) {
  await (await db()).put("preferences", value, key);
}

export async function getDownloads(): Promise<DownloadRecord[]> {
  const records: DownloadRecord[] = await (await db()).getAll("downloads");
  if (!records.length || typeof caches === "undefined") return [];
  const entries = new Set((await (await caches.open(AUDIO_CACHE)).keys()).map((request) => request.url));
  return records.filter((record) => entries.has(new Request(record.audioUrl).url));
}

export async function getOfflinePlaylists(): Promise<OfflinePlaylist[]> {
  const database = await db();
  const keys = await database.getAllKeys("preferences", IDBKeyRange.bound(PLAYLIST_PREFIX, PLAYLIST_PREFIX + "\uffff"));
  const records = await Promise.all(keys.map((key) => database.get("preferences", key) as Promise<OfflinePlaylist | undefined>));
  return records.filter((record): record is OfflinePlaylist => Boolean(record?.id && Array.isArray(record.tracks)));
}

export async function rememberOfflinePlaylist(playlist: OfflinePlaylist) {
  await (await db()).put("preferences", playlist, PLAYLIST_PREFIX + playlist.id);
}

export async function downloadEpisode(
  input: Pick<DownloadRecord, "episodeId" | "audioUrl" | "title">,
  signal?: AbortSignal,
  onProgress?: (value: number) => void,
): Promise<DownloadRecord> {
  const database = await db();
  const existing = await database.get("downloads", input.episodeId) as DownloadRecord | undefined;
  const cache = await caches.open(AUDIO_CACHE);
  const request = new Request(input.audioUrl);
  if (existing?.audioUrl === input.audioUrl && await cache.match(request)) return existing;
  const response = await fetch(input.audioUrl, { signal, mode: "cors" });
  if (response.status !== 200) throw new Error(`Download failed (${response.status})`);
  const contentType = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!/^(audio|video)\//.test(contentType) && contentType !== "application/octet-stream" && contentType !== "application/ogg") {
    throw new Error("The download did not contain audio.");
  }
  const length = Number(response.headers.get("content-length"));
  const total = Number.isSafeInteger(length) && length > 0 ? length : 0;
  const encoding = response.headers.get("content-encoding")?.trim().toLowerCase();
  // Fetch decodes HTTP encodings before exposing response.body. Content-Length
  // may describe compressed bytes; a CORS response may hide Content-Encoding.
  const exactLength = total && (encoding === "identity" || (!encoding && response.type !== "cors")) ? total : 0;
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Streaming downloads are unavailable in this browser.");
  let received = 0, reported = -1, complete = false, cached = false;
  let streamFailure: unknown;
  // Let the browser's existing Cache Storage writer consume the network body.
  // Retain only the current stream chunk, not an ArrayBuffer[]/full audio Blob.
  // Cache.put publishes a response only after consuming its complete body.
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        signal?.throwIfAborted();
        const { done, value } = await reader.read();
        signal?.throwIfAborted();
        if (done) {
          if (!received || (exactLength && received !== exactLength)) throw new Error("Incomplete audio download.");
          complete = true;
          controller.close();
          return;
        }
        received += value.byteLength;
        if (!Number.isSafeInteger(received) || (exactLength && received > exactLength)) throw new Error("Invalid audio download length.");
        controller.enqueue(value);
        const progress = total ? Math.min(99, Math.round((received / total) * 100)) : 0;
        if (progress !== reported) { reported = progress; onProgress?.(progress); }
      } catch (error) { streamFailure = error; controller.error(error); }
    },
    cancel(reason) { return reader.cancel(reason); },
  });
  // Preserve the prior stored response MIME normalization and cache key.
  const mime = new Blob([], { type: response.headers.get("content-type") ?? "audio/mpeg" }).type;
  let record: DownloadRecord;
  try {
    await cache.put(request, new Response(body, { headers: { "Content-Type": mime } }));
    cached = true;
    if (!complete) throw new Error("Incomplete audio download.");
    signal?.throwIfAborted();
    record = { ...input, downloadedAt: new Date().toISOString(), size: received, status: "complete" };
    await database.put("downloads", record);
  } catch (error) {
    if (cached && existing?.audioUrl !== input.audioUrl) await removeUnusedAudio(cache, input.audioUrl).catch(() => undefined);
    signal?.throwIfAborted();
    if (error instanceof DOMException && error.name === "QuotaExceededError") throw error;
    throw streamFailure ?? error;
  } finally {
    if (!complete) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  if (existing && existing.audioUrl !== record.audioUrl) await removeUnusedAudio(cache, existing.audioUrl).catch(() => undefined);
  onProgress?.(100);
  return record;
}

async function removeUnusedAudio(cache: Cache, audioUrl: string) {
  const request = new Request(audioUrl);
  const records: DownloadRecord[] = await (await db()).getAll("downloads");
  if (!records.some((record) => new Request(record.audioUrl).url === request.url)) await cache.delete(request);
}

export async function removeDownload(episodeId: string) {
  const database = await db();
  const record = await database.get("downloads", episodeId) as DownloadRecord | undefined;
  await database.delete("downloads", episodeId);
  if (record) await removeUnusedAudio(await caches.open(AUDIO_CACHE), record.audioUrl).catch(() => undefined);
}

export async function getPlayableUrl(audioUrl: string): Promise<{ url: string; revoke: boolean }> {
  const cached = await (await caches.open(AUDIO_CACHE)).match(new Request(audioUrl));
  if (!cached) return { url: audioUrl, revoke: false };
  return { url: URL.createObjectURL(await cached.blob()), revoke: true };
}
