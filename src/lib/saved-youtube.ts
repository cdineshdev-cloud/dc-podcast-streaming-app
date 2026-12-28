import "server-only";

import { getFirebaseAdmin } from "@/lib/firebase/admin";
import {
  parseYoutubeVideo,
  youtubeThumbnail,
  youtubeVideoId,
  youtubeWatchUrl,
  type YoutubeResult,
} from "@/lib/youtube-link";

const SETTINGS_COLLECTION = "podPublicSettings";
const SETTINGS_DOC = "savedYoutube";
const SAVED_COLLECTION = "podSavedYoutube";
const MAX_SAVED_ITEMS = 200;

function settings() {
  return getFirebaseAdmin().firestore.collection(SETTINGS_COLLECTION).doc(SETTINGS_DOC);
}

function collection() {
  return getFirebaseAdmin().firestore.collection(SAVED_COLLECTION);
}

function defaultThumbnail(id: string): string {
  return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
}

function normalizeThumbnail(id: string, value?: unknown): string {
  if (typeof value === "string") {
    const validated = youtubeThumbnail(value, id);
    if (validated) return validated;
  }
  return defaultThumbnail(id);
}

function extractVideoId(input: { id?: string; url?: string }): string | null {
  if (typeof input.id === "string" && youtubeVideoId.test(input.id.trim())) {
    return input.id.trim();
  }
  if (typeof input.url === "string" && input.url.trim()) {
    const parsed = parseYoutubeVideo(input.url.trim());
    if (parsed && youtubeVideoId.test(parsed)) return parsed;
  }
  return null;
}

export async function readSavedYoutubeVisibility(): Promise<boolean> {
  try {
    return (await settings().get()).get("visible") === true;
  } catch {
    return false;
  }
}

export async function writeSavedYoutubeVisibility(visible: boolean): Promise<void> {
  await settings().set({ visible: Boolean(visible) }, { merge: true });
}

export async function listSavedYoutube(): Promise<YoutubeResult[]> {
  try {
    const snap = await collection().orderBy("savedAt", "desc").limit(MAX_SAVED_ITEMS).get();
    const results: YoutubeResult[] = [];
    for (const doc of snap.docs) {
      const data = doc.data();
      const id = typeof data.id === "string" && youtubeVideoId.test(data.id) ? data.id : doc.id;
      if (!youtubeVideoId.test(id)) continue;
      const title = typeof data.title === "string" && data.title.trim()
        ? data.title.trim()
        : "Saved YouTube video";
      const channel = typeof data.channel === "string" && data.channel.trim()
        ? data.channel.trim()
        : "YouTube";
      const thumbnail = normalizeThumbnail(id, data.thumbnail);
      const publishedAt = typeof data.publishedAt === "string" && data.publishedAt.trim()
        ? data.publishedAt.trim()
        : undefined;
      results.push({
        id,
        title,
        channel,
        thumbnail,
        ...(publishedAt ? { publishedAt } : {}),
      });
    }
    return results;
  } catch {
    return [];
  }
}

export async function resolveYoutubeMetadata(
  id: string,
  title?: string,
  channel?: string,
  thumbnail?: string,
): Promise<YoutubeResult> {
  let resolvedTitle = typeof title === "string" ? title.trim() : "";
  let resolvedChannel = typeof channel === "string" ? channel.trim() : "";

  if (!resolvedTitle) {
    const watchUrl = youtubeWatchUrl(id);
    if (watchUrl) {
      try {
        const res = await fetch(
          "https://www.youtube.com/oembed?url=" + encodeURIComponent(watchUrl) + "&format=json",
          { signal: AbortSignal.timeout(6000) },
        );
        if (res.ok) {
          const data = (await res.json()) as { title?: unknown; author_name?: unknown };
          if (typeof data.title === "string" && data.title.trim()) {
            resolvedTitle = data.title.trim();
          }
          if (!resolvedChannel && typeof data.author_name === "string" && data.author_name.trim()) {
            resolvedChannel = data.author_name.trim();
          }
        }
      } catch {
        // Fall back to defaults below
      }
    }
  }

  return {
    id,
    title: resolvedTitle || "Saved YouTube video",
    channel: resolvedChannel || "YouTube",
    thumbnail: normalizeThumbnail(id, thumbnail),
  };
}

export async function saveYoutubeVideo(input: {
  id?: string;
  url?: string;
  title?: string;
  channel?: string;
  thumbnail?: string;
  publishedAt?: string;
}): Promise<YoutubeResult> {
  const id = extractVideoId(input);
  if (!id) {
    throw new Error("Invalid YouTube video ID or URL");
  }
  const watchUrl = youtubeWatchUrl(id);
  if (!watchUrl) {
    throw new Error("Invalid YouTube watch URL");
  }
  const meta = await resolveYoutubeMetadata(id, input.title, input.channel, input.thumbnail);
  const publishedAt = typeof input.publishedAt === "string" && input.publishedAt.trim()
    ? input.publishedAt.trim()
    : undefined;
  const thumbnail = meta.thumbnail;

  await collection().doc(id).set(
    {
      id,
      url: watchUrl,
      title: meta.title,
      channel: meta.channel,
      ...(thumbnail ? { thumbnail } : {}),
      ...(publishedAt ? { publishedAt } : {}),
      savedAt: Date.now(),
    },
    { merge: true },
  );

  return {
    ...meta,
    ...(publishedAt ? { publishedAt } : {}),
  };
}

export async function unsaveYoutubeVideo(id: string): Promise<void> {
  if (!youtubeVideoId.test(id)) {
    throw new Error("Invalid YouTube video ID");
  }
  await collection().doc(id).delete();
}

export async function isYoutubeSaved(id: string): Promise<boolean> {
  if (!youtubeVideoId.test(id)) return false;
  return (await collection().doc(id).get()).exists;
}
