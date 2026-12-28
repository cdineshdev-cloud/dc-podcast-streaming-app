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
export const PODCAST_TOPICS = [{ label: "Personal Growth", query: "Personal growth podcasts India" }, { label: "Learning", query: "Deep learning and study techniques" }, { label: "Technology", query: "Technology podcasts India" }, { label: "Career & Finance", query: "Career development personal finance India" }, { label: "Lifestyle", query: "Indian podcast healthy lifestyle daily habits" }, { label: "Podcasts & Stories", query: "Indian entrepreneur interviews podcast" }, { label: "Cybersecurity", query: "Cybersecurity career roadmap India" }, { label: "Interviews", query: "Indian podcast interviews" }, { label: "Mindset", query: "Indian podcast growth mindset" }, { label: "Habits", query: "Indian podcast daily habits" }, { label: "Study skills", query: "Indian Tamil English podcast study skills learning focus" }, { label: "Communication", query: "communication skills podcast improve" }, { label: "Tamil podcasts", query: "Tamil personal development podcast" }, { label: "English podcasts", query: "English personal development podcasts India" }]; export const FOR_YOU_MORE_QUERIES: string[] = ["Indian entrepreneur interviews", "Tamil personal development podcast", "Mindset transformation interviews", "Technology podcasts India", "Daily discipline and habits", "Self improvement Tamil", "Personal finance India podcast", "Productivity and focus English", "Indian startup founder podcast", "Life lessons interviews"]; export const CATEGORY_MORE_QUERIES: Record<string, string[]> = { Cybersecurity: ["Cybersecurity for absolute beginners", "SOC analyst fresher roadmap", "Computer networking fundamentals", "Linux for cybersecurity beginners", "Python for cybersecurity beginners", "Cybersecurity interview preparation India", "Web application security fundamentals", "Blue team beginner tutorials"], "Personal Growth": ["Mindset transformation interviews", "Self improvement Tamil", "Life lessons interviews", "Personal development English India"], Learning: ["Learning strategies for beginners", "Productivity and focus English", "Study skills Tamil podcast", "How to build professional skills"], Technology: ["Technology career podcasts", "AI software engineering podcast India", "Tamil tech podcast latest", "Indian startup founder podcast"], "Career & Finance": ["Personal finance India podcast", "Career development India", "How to build professional skills", "IT jobs career advice"], Lifestyle: ["Daily discipline and habits", "Healthy lifestyle India", "Productivity and focus English", "Tamil healthy lifestyle podcast"], "Podcasts & Stories": ["Indian podcasts English", "Long form interviews India", "Indian startup founder podcast", "Tamil podcast interviews"] };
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




