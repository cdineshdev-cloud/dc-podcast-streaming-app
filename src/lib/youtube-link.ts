/** Accept only a YouTube video identifier or explicitly supported HTTPS watch URL. */
export const youtubeVideoId = /^[A-Za-z0-9_-]{11}$/;
export function parseYoutubeVideo(value: string): string | null {
  const text = value.trim();
  if (youtubeVideoId.test(text)) return text;
  if (text.length > 512) return null;
  try {
    const url = new URL(text);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    const host = url.hostname;
    let id = "";
    if (host === "youtu.be") id = url.pathname.slice(1);
    else if (["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"].includes(host)) {
      if (/^\/(shorts|live)\/[A-Za-z0-9_-]{11}$/.test(url.pathname)) id=url.pathname.split("/")[2];
      else {
        if (url.pathname !== "/watch" || url.searchParams.getAll("v").length !== 1) return null;
        id = url.searchParams.get("v") ?? "";
      }
    }
    return youtubeVideoId.test(id) ? id : null;
  } catch { return null; }
}
export const youtubeWatchUrl = (id: string) => youtubeVideoId.test(id) ? "https://www.youtube.com/watch?v=" + id : null;
export type YoutubeResult = { id: string; title: string; channel: string; thumbnail?: string; publishedAt?: string };
export type YoutubeAvailability = { visible: boolean; available: boolean; contact?: string; checking?: boolean; connectionError?: boolean; refresh?: () => void };


// Only provider thumbnail metadata for this exact video, never arbitrary URLs.
export function youtubeThumbnail(value: unknown, id: string): string | undefined {
  if (typeof value !== "string" || !youtubeVideoId.test(id)) return;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && url.hostname === "i.ytimg.com" && !url.username && !url.password && !url.port && !url.search && !url.hash
      && new RegExp("^/vi(?:_webp)?/" + id + "/(?:default|mqdefault|hqdefault|sddefault|maxresdefault)\\.(?:jpg|webp)$").test(url.pathname)) return url.href;
  } catch { /* invalid metadata */ }
}
/** An explicit Hindi query is distinct from generic Indian/English/Tamil
 * discovery. This checks only search intent, never a video's spoken language. */
export const hasHindiSearchIntent = (query: string): boolean =>
 !/\b(?:no|not|without|exclude|avoid|except)\s+hindi\b/i.test(query) && (/\bhindi\b/i.test(query) || [...query].some(char => /\p{Script=Devanagari}/u.test(char) && /\p{Letter}/u.test(char)));
export const PODCAST_DISCOVERY_QUERY = "featured";
export const PODCAST_TOPICS = [
  { label: "Tech", query: "Tamil English tech podcast latest" },
  { label: "Cybersecurity jobs", query: "cybersecurity jobs career roadmap Tamil English" },
  { label: "IT jobs", query: "IT jobs software career interview Tamil English" },
  { label: "Interviews", query: "Tamil English podcast interviews latest" },
  { label: "Mindset", query: "mindset podcast growth Tamil English" },
  { label: "Habits", query: "daily habits productivity podcast Tamil English" },
  { label: "Study skills", query: "study skills learning focus Tamil English podcast" },
  { label: "Lifestyle", query: "healthy lifestyle habits podcast Tamil English" },
  { label: "Personal finance", query: "personal finance money podcast Tamil English" },
  { label: "Career", query: "career growth tech skills podcast Tamil English" },
  { label: "Communication", query: "communication skills speaking improve Tamil English" },
  { label: "Tamil podcasts", query: "Tamil mindset tech career finance podcast" },
  { label: "English podcasts", query: "English mindset tech career communication podcast" },
];
const positionKey = "pod:youtube-session-positions:v1";
const memory = new Map<string, number>();
export function youtubeResumePosition(id: string): number {
  if (!youtubeVideoId.test(id)) return 0;
  if (memory.has(id)) return memory.get(id) ?? 0;
  try {
    const value = JSON.parse(sessionStorage.getItem(positionKey) ?? "{}")[id];
    if (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 864000) return value;
  } catch { /* session storage may be disabled */ }
  return 0;
}
export function rememberYoutubePosition(id: string, seconds: number) {
  if (!youtubeVideoId.test(id) || !Number.isFinite(seconds) || seconds < 0 || seconds > 864000) return;
  memory.delete(id); memory.set(id, seconds);
  while (memory.size > 30) memory.delete(memory.keys().next().value!);
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(positionKey) ?? "{}");
    const entries = stored && typeof stored === "object" ? Object.entries(stored).filter(([key, value]) => youtubeVideoId.test(key) && typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 864000 && key !== id) : [];
    sessionStorage.setItem(positionKey, JSON.stringify(Object.fromEntries([...entries.slice(-29), [id, seconds]])));
  } catch { /* in-memory fallback */ }
}




