import { expect, it, vi } from "vitest";
import { playlistSchema } from "@/lib/schemas";
import { canDownloadEpisode, emptyPolicy, isOnlineOnly, updateOnlineOnlyPolicy } from "@/lib/playlist-availability";
import { makeOfflinePlaylist, savePlaylistTracks } from "@/lib/offline-playlist";
import type { Episode, Playlist } from "@/types/podcast";
const playlist: Playlist = {id:"pl", podcastId:"pod", title:"Fixture", description:"Synthetic", order:1, status:"published", accent:"blue", episodeCount:1};
const episode: Episode = {id:"ep", playlistId:"pl", podcastId:"pod", title:"Fixture", description:"Synthetic", audioUrl:"https://example.invalid/fixture.wav", duration:1, order:1, episodeNumber:1, publishedAt:"", status:"published"};
it("accepts legacy and both explicit availability choices but rejects unknown values", () => {
  expect(playlistSchema.parse(playlist).availability).toBeUndefined();
  expect(playlistSchema.parse({...playlist,availability:"online-only"}).availability).toBe("online-only");
  expect(playlistSchema.parse({...playlist,availability:"online-offline"}).availability).toBe("online-offline");
  expect(playlistSchema.safeParse({...playlist,availability:"unknown"}).success).toBe(false);
});
it("blocks online-only playlist batch, individual and old cached identity; preserves permission on incomplete snapshots", async () => {
  const restricted = {...playlist, availability:"online-only" as const};
  expect(makeOfflinePlaylist(restricted,[episode]).tracks).toEqual([]);
  const download = vi.fn(async()=>true);
  await savePlaylistTracks(makeOfflinePlaylist(restricted,[episode]),download,vi.fn());
  expect(download).not.toHaveBeenCalled();
  const policy = updateOnlineOnlyPolicy(emptyPolicy,[restricted],[episode]);
  expect(canDownloadEpisode(policy,episode)).toBe(false);
  expect(isOnlineOnly(policy,{id:"ep",playlistId:""})).toBe(true);
  expect(updateOnlineOnlyPolicy(policy,[],[])).toEqual(policy);
  expect(canDownloadEpisode(updateOnlineOnlyPolicy(policy,[playlist],[episode]),episode)).toBe(true);
  expect(canDownloadEpisode(emptyPolicy,{...episode,youtubeVideoId:"abc"})).toBe(false);
});
