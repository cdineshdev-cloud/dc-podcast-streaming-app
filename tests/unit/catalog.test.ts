import { describe, expect, it } from "vitest";
import { demoCatalog } from "@/lib/demo-data";

describe("demo catalog integrity", () => {
  it("keeps every playlist attached to a podcast", () => {
    const podcastIds = new Set(demoCatalog.podcasts.map((item) => item.id));
    expect(demoCatalog.playlists.every((item) => podcastIds.has(item.podcastId))).toBe(true);
  });
  it("keeps every episode attached to a playlist", () => {
    const playlistIds = new Set(demoCatalog.playlists.map((item) => item.id));
    expect(demoCatalog.episodes.every((item) => playlistIds.has(item.playlistId))).toBe(true);
  });
  it("exposes only published demo content", () => {
    expect([...demoCatalog.categories, ...demoCatalog.podcasts, ...demoCatalog.playlists, ...demoCatalog.episodes].every((item) => item.status === "published")).toBe(true);
  });
});
