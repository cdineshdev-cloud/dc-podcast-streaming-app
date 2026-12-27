// Only portable public catalog IDs. Never embed media URLs, tokens or audio.
const POD = "https://dc-podcast-streaming-app-hygu.vercel.app";
const VALID_ID = /^[A-Za-z0-9_-]{1,80}$/;
const MAX_IDS = 100;
const MAX_HASH = 8000;

export function makeSavedPodLink(ids: string[]): string | null {
  const unique = [...new Set(ids)];
  if (!unique.length || unique.length > MAX_IDS || unique.some(id => !VALID_ID.test(id))) return null;
  const hash = "#saved=" + unique.join(",");
  if (hash.length > MAX_HASH) return null;
  return POD + "/?view=downloads" + hash;
}

export function readSavedPodLink(hash: string): string[] {
  if (hash.length > MAX_HASH || !hash.startsWith("#saved=")) return [];
  const ids = hash.slice(7).split(",");
  if (ids.length > MAX_IDS || ids.some(id => !VALID_ID.test(id))) return [];
  return [...new Set(ids)];
}
