import type { Episode, Playlist, PlaylistAvailability } from "@/types/podcast";

export type OnlineOnlyPolicy = {
  playlists: string[];
  episodes: string[];
  offlinePlaylists?: string[];
  offlineEpisodes?: string[];
};
export const emptyPolicy: OnlineOnlyPolicy = { playlists: [], episodes: [], offlinePlaylists: [], offlineEpisodes: [] };
const key = "pod-online-only-policy-v1";

export function normalizeAvailability(availability?: PlaylistAvailability): PlaylistAvailability {
  if (availability === "online-only" || availability === "offline-only") return availability;
  return "online-offline";
}

export function playlistAvailabilityBadge(availability?: PlaylistAvailability): string {
  const mode = normalizeAvailability(availability);
  if (mode === "online-only") return "Online only";
  if (mode === "offline-only") return "Offline only";
  return "Online / Offline";
}

export function playlistAvailabilityMessage(availability?: PlaylistAvailability): string {
  const mode = normalizeAvailability(availability);
  if (mode === "online-only") return "Online streaming only — downloads are disabled for this playlist.";
  if (mode === "offline-only") return "Offline only — download episodes to listen; online streaming is disabled.";
  return "Stream online or download episodes to listen offline.";
}

export function readOnlineOnlyPolicy(): OnlineOnlyPolicy {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "null");
    if (Array.isArray(value?.playlists) && Array.isArray(value?.episodes)) {
      return {
        playlists: value.playlists.filter((id: unknown) => typeof id === "string"),
        episodes: value.episodes.filter((id: unknown) => typeof id === "string"),
        offlinePlaylists: Array.isArray(value?.offlinePlaylists) ? value.offlinePlaylists.filter((id: unknown) => typeof id === "string") : [],
        offlineEpisodes: Array.isArray(value?.offlineEpisodes) ? value.offlineEpisodes.filter((id: unknown) => typeof id === "string") : [],
      };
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
  const offlinePlaylists = new Set(previous.offlinePlaylists ?? []);
  const offlineEpisodes = new Set(previous.offlineEpisodes ?? []);
  const known = new Map(playlists.map(playlist => [playlist.id, playlist]));
  for (const playlist of playlists) {
    if (playlist.availability === "online-only") restrictedPlaylists.add(playlist.id);
    else restrictedPlaylists.delete(playlist.id);
    if (playlist.availability === "offline-only") offlinePlaylists.add(playlist.id);
    else offlinePlaylists.delete(playlist.id);
  }
  for (const episode of episodes) {
    if (restrictedPlaylists.has(episode.playlistId)) restrictedEpisodes.add(episode.id);
    else if (known.has(episode.playlistId)) restrictedEpisodes.delete(episode.id);
    if (offlinePlaylists.has(episode.playlistId)) offlineEpisodes.add(episode.id);
    else if (known.has(episode.playlistId)) offlineEpisodes.delete(episode.id);
  }
  return {
    playlists: [...restrictedPlaylists].sort(),
    episodes: [...restrictedEpisodes].sort(),
    offlinePlaylists: [...offlinePlaylists].sort(),
    offlineEpisodes: [...offlineEpisodes].sort(),
  };
}

export function isOnlineOnly(policy: OnlineOnlyPolicy, episode: Pick<Episode, "id" | "playlistId" | "playlistAvailability">): boolean {
  return episode.playlistAvailability === "online-only" || policy.playlists.includes(episode.playlistId) || policy.episodes.includes(episode.id);
}

export function isOfflineOnly(policy: OnlineOnlyPolicy, episode: Pick<Episode, "id" | "playlistId" | "playlistAvailability">): boolean {
  return episode.playlistAvailability === "offline-only" || (policy.offlinePlaylists ?? []).includes(episode.playlistId) || (policy.offlineEpisodes ?? []).includes(episode.id);
}

export function canDownloadEpisode(policy: OnlineOnlyPolicy, episode: Episode): boolean {
  return !isOnlineOnly(policy, episode) && !episode.youtubeVideoId && !!episode.audioUrl;
}

export function canStreamEpisode(policy: OnlineOnlyPolicy, episode: Pick<Episode, "id" | "playlistId" | "playlistAvailability">): boolean {
  return !isOfflineOnly(policy, episode);
}
