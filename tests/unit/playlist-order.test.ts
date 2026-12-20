import { describe, expect, it } from "vitest";
import { formatPlaylistDate } from "@/lib/format";
import { movePlaylistItem, sortPlaylistItems } from "@/lib/playlist-order";

const input = [{ id: "a", order: 1 }, { id: "b", order: 2 }, { id: "c", order: 3 }];
describe("playlist order", () => {
  it("moves an episode one position and changes only necessary rows", () => {
    expect(movePlaylistItem(input, "b", "up")).toEqual([{ id: "b", order: 1 }, { id: "a", order: 2 }]);
    expect(movePlaylistItem(input, "b", "down")).toEqual([{ id: "c", order: 2 }, { id: "b", order: 3 }]);
    expect(input.map((item) => item.id)).toEqual(["a", "b", "c"]);
  });
  it("does not wrap around or add a missing episode", () => {
    expect(movePlaylistItem(input, "a", "up")).toEqual([]);
    expect(movePlaylistItem(input, "c", "down")).toEqual([]);
    expect(movePlaylistItem(input, "other-playlist-id", "up")).toEqual([]);
  });
  it("creates a stable visible order even for legacy duplicates", () => {
    const legacy = input.map((item) => ({ ...item, order: 0 })).reverse();
    const updates = new Map(movePlaylistItem(legacy, "b", "up").map((item) => [item.id, item.order]));
    const sorted = sortPlaylistItems(legacy.map((item) => ({ ...item, order: updates.get(item.id) ?? item.order })));
    expect(sorted.map((item) => item.id)).toEqual(["b", "a", "c"]);
  });
});
describe("playlist-only date labels", () => {
  it("prints the calendar date consistently and hides missing legacy dates", () => {
    expect(formatPlaylistDate("2026-12-20")).toBe("20 Dec 2026");
    expect(formatPlaylistDate()).toBe("");
    expect(formatPlaylistDate("invalid")).toBe("");
  });
});
