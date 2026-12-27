import { expect, it } from "vitest";
import { makeEpisodePodLink, readEpisodePodLink, resolveSharedEpisode } from "@/lib/episode-pod-link";
import type { Catalog, Episode, Playlist } from "@/types/podcast";

it("encodes only the public episode identity on the canonical standalone Pod origin", () => {
  const url = new URL(makeEpisodePodLink("lesson_123-Ab")!);
  expect(url.origin).toBe("https://dc-podcast-streaming-app-hygu.vercel.app");
  expect(url.pathname).toBe("/");
  expect(url.search).toBe("");
  expect(readEpisodePodLink(url.hash)).toBe("lesson_123-Ab");
});
it("rejects URLs, tokens, attributes, malformed/encoded or oversized IDs", () => {
  for (const id of ["", "a\n", "a b", "a".repeat(81), "https://example.invalid/audio?token=secret", "a&token=secret", "%2Fa", "a#b", "a/b"]) {
    expect(makeEpisodePodLink(id)).toBeNull();
    expect(readEpisodePodLink("#episode=" + id)).toBeNull();
  }
  expect(readEpisodePodLink("#saved=a")).toBeNull();
  expect(makeEpisodePodLink("a".repeat(80))).not.toBeNull();
});
it("resolves the exact published episode under its matching published playlist only", () => {
  const ep = { id: "target", podcastId: "pod", playlistId: "list", status: "published" } as Episode;
  const pl = { id: "list", podcastId: "pod", status: "published" } as Playlist;
  const c: Catalog = { categories: [], podcasts: [], playlists: [pl], episodes: [ep] };
  expect(resolveSharedEpisode(c, "target")).toEqual({ episode: ep, playlist: pl });
  expect(resolveSharedEpisode(c, "other")).toBeNull();
  expect(resolveSharedEpisode({...c, playlists: [{...pl, status: "draft"}]}, "target")).toBeNull();
  expect(resolveSharedEpisode({...c, playlists: [{...pl, podcastId: "other"}]}, "target")).toBeNull();
  expect(resolveSharedEpisode({...c, episodes: [{...ep, status: "draft"}]}, "target")).toBeNull();
});
