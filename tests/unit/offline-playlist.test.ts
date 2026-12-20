import { expect, it, vi } from "vitest";
import { availableOfflineTracks, makeOfflinePlaylist, sameOfflinePlaylist, savePlaylistTracks } from "@/lib/offline-playlist";
import type { DownloadRecord, Episode } from "@/types/podcast";

const media = (id: string, audioUrl = `/api/audio/${id}?v=1`): Episode => ({
  id, audioUrl, title: `தமிழ் ${id}`, description: "", duration: 60, podcastId: "pod", playlistId: "pl", order: 1, episodeNumber: 1, publishedAt: "", status: "published",
});
const group = { id: "pl", title: "Japanese Habits" };
const saved = (episode: Episode): DownloadRecord => ({ episodeId: episode.id, audioUrl: episode.audioUrl, title: episode.title, status: "complete", size: 3, downloadedAt: "" });

it("keeps playlist order, skips unpublished tracks and collapses duplicate ids", () => {
  const list = makeOfflinePlaylist(group, [media("b"), { ...media("d"), status: "draft" }, media("a"), media("b", "/old")]);
  expect(list.tracks.map((t) => t.id)).toEqual(["b", "a"]);
  expect(list.tracks[0].audioUrl).toBe(media("b").audioUrl);
});

it("never counts an obsolete downloaded revision as the current track", () => {
  const a = media("a"); const b = media("b");
  const list = makeOfflinePlaylist(group, [b, a]);
  const index = new Map([["a", saved(a)], ["b", saved(media("b", "/older"))]]);
  expect(availableOfflineTracks(list, index).map((t) => t.id)).toEqual(["a"]);
  expect(sameOfflinePlaylist(list, makeOfflinePlaylist(group, [a, b]))).toBe(false);
  expect(sameOfflinePlaylist(list, makeOfflinePlaylist(group, [b, a]))).toBe(true);
});

it("saves sequentially, retains the progress before a failure, and can finish on retry", async () => {
  const list = makeOfflinePlaylist(group, [media("b"), media("a"), media("c")]);
  const run = vi.fn(async ({ id }: { id: string }) => id !== "a");
  const report = vi.fn();
  expect(await savePlaylistTracks(list, run, report)).toEqual({ complete: 1, total: 3, failed: "தமிழ் a" });
  expect(run.mock.calls.map(([t]) => t.id)).toEqual(["b", "a"]);
  expect(report.mock.calls).toEqual([[1]]);
  const resumed = vi.fn(async () => true);
  expect(await savePlaylistTracks(list, resumed, report)).toEqual({ complete: 3, total: 3 });
  expect(resumed).toHaveBeenCalledTimes(3);
});
