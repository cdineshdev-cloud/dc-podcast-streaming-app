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
      if (url.pathname !== "/watch" || url.searchParams.getAll("v").length !== 1) return null;
      id = url.searchParams.get("v") ?? "";
    }
    return youtubeVideoId.test(id) ? id : null;
  } catch { return null; }
}
export const youtubeWatchUrl = (id: string) => youtubeVideoId.test(id) ? "https://www.youtube.com/watch?v=" + id : null;
export type YoutubeResult = { id: string; title: string; channel: string; thumbnail?: string };
export type YoutubeAvailability = { visible: boolean; available: boolean; contact?: string };


// Only provider thumbnail metadata for this exact video, never arbitrary URLs.
export function youtubeThumbnail(value: unknown, id: string): string | undefined {
  if (typeof value !== "string" || !youtubeVideoId.test(id)) return;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && url.hostname === "i.ytimg.com" && !url.username && !url.password && !url.port && !url.search && !url.hash
      && new RegExp("^/vi(?:_webp)?/" + id + "/(?:default|mqdefault|hqdefault|sddefault|maxresdefault)\\.(?:jpg|webp)$").test(url.pathname)) return url.href;
  } catch { /* invalid metadata */ }
}
export const PODCAST_DISCOVERY_QUERY = "podcast interviews learning";
