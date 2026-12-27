import type { Catalog } from "@/types/podcast";

// Public catalogue identity only. Never serialize audio URLs or credentials.
const POD = "https://dc-podcast-streaming-app-hygu.vercel.app";
const validId = (id: string) => id.length > 0 && id.length <= 80 && !/[^A-Za-z0-9_-]/.test(id);

export function makeEpisodePodLink(episodeId: string): string | null {
  return validId(episodeId) ? POD + "/#episode=" + episodeId : null;
}

export function readEpisodePodLink(hash: string): string | null {
  if (!hash.startsWith("#episode=")) return null;
  const id = hash.slice(9);
  return validId(id) ? id : null;
}

export function resolveSharedEpisode(catalog: Catalog, id: string) {
  if (!validId(id)) return null;
  const episode = catalog.episodes.find(item => item.id === id && item.status === "published");
  if (!episode) return null;
  const playlist = catalog.playlists.find(item => item.id === episode.playlistId && item.podcastId === episode.podcastId && item.status === "published");
  return playlist ? { episode, playlist } : null;
}
