import type { DownloadRecord, Episode, OfflinePlaylist, Playlist } from "@/types/podcast";

export function makeOfflinePlaylist(playlist: Pick<Playlist, "id" | "title" | "availability">, episodes: readonly Episode[]): OfflinePlaylist {
  if (playlist.availability === "online-only") return { id: playlist.id, title: playlist.title, tracks: [] };
  const tracks = new Map<string, OfflinePlaylist["tracks"][number]>();
  for (const episode of episodes) {
    if (episode.status !== "published" || episode.playlistAvailability === "online-only" || episode.youtubeVideoId || !episode.audioUrl || tracks.has(episode.id)) continue;
    const { id, title, audioUrl, duration } = episode;
    tracks.set(id, { id, title, audioUrl, duration });
  }
  return { id: playlist.id, title: playlist.title, tracks: [...tracks.values()] };
}

export function availableOfflineTracks(playlist: OfflinePlaylist, records: ReadonlyMap<string, DownloadRecord>) {
  return playlist.tracks.filter((track) => records.get(track.id)?.audioUrl === track.audioUrl);
}

export function sameOfflinePlaylist(a: OfflinePlaylist | undefined, b: OfflinePlaylist) {
  return Boolean(a && a.title === b.title && a.tracks.length === b.tracks.length &&
    a.tracks.every((track, i) => {
      const match = b.tracks[i];
      return track.id === match.id && track.audioUrl === match.audioUrl && track.title === match.title && track.duration === match.duration;
    }));
}

/** Sequential so an existing single-episode download can be shared and the device isn't flooded. */
export async function savePlaylistTracks(
  playlist: OfflinePlaylist,
  downloadTrack: (track: OfflinePlaylist["tracks"][number]) => Promise<boolean>,
  reportProgress: (done: number) => void,
) {
  let complete = 0;
  for (const track of playlist.tracks) {
    if (!await downloadTrack(track)) return { complete, total: playlist.tracks.length, failed: track.title };
    reportProgress(++complete);
  }
  return { complete, total: playlist.tracks.length };
}

