import type { Episode, Playlist } from "@/types/podcast";

export type OnlineOnlyPolicy = { playlists: string[]; episodes: string[] };
export const emptyPolicy: OnlineOnlyPolicy = { playlists: [], episodes: [] };
const key = "pod-online-only-policy-v1";

export function readOnlineOnlyPolicy(): OnlineOnlyPolicy {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "null");
    if (Array.isArray(value?.playlists) && Array.isArray(value?.episodes)) {
      return { playlists: value.playlists.filter((id: unknown) => typeof id === "string"), episodes: value.episodes.filter((id: unknown) => typeof id === "string") };
    }
  } catch { /* Storage may be blocked. */ }
  return emptyPolicy;
}

export function rememberOnlineOnlyPolicy(policy: OnlineOnlyPolicy) {
  try { localStorage.setItem(key, JSON.stringify(policy)); } catch { /* Keep current in-memory restrictions. */ }
}

/** Never clear a known restriction due to a partial/offline catalog snapshot. */
export function updateOnlineOnlyPolicy(previous: OnlineOnlyPolicy, playlists: readonly Playlist[], episodes: readonly Episode[]): OnlineOnlyPolicy {
  const restrictedPlaylists = new Set(previous.playlists);
  const restrictedEpisodes = new Set(previous.episodes);
  const known = new Map(playlists.map(playlist => [playlist.id, playlist]));
  for (const playlist of playlists) {
    if (playlist.availability === "online-only") restrictedPlaylists.add(playlist.id);
    else restrictedPlaylists.delete(playlist.id);
  }
  for (const episode of episodes) {
    if (restrictedPlaylists.has(episode.playlistId)) restrictedEpisodes.add(episode.id);
    else if (known.has(episode.playlistId)) restrictedEpisodes.delete(episode.id);
  }
  return { playlists: [...restrictedPlaylists].sort(), episodes: [...restrictedEpisodes].sort() };
}

export function isOnlineOnly(policy: OnlineOnlyPolicy, episode: Pick<Episode, "id" | "playlistId" | "playlistAvailability">): boolean {
  return episode.playlistAvailability === "online-only" || policy.playlists.includes(episode.playlistId) || policy.episodes.includes(episode.id);
}

export function canDownloadEpisode(policy: OnlineOnlyPolicy, episode: Episode): boolean {
  return !isOnlineOnly(policy, episode) && !episode.youtubeVideoId && !!episode.audioUrl;
}
