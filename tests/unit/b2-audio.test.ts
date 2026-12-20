// @vitest-environment node
import { describe, expect, it, vi, beforeEach } from "vitest";
import { audioKeyPattern, audioType, b2Host } from "@/lib/b2-audio-format";
import { episodeSchema, playlistSchema } from "@/lib/schemas";
import { GET } from "@/app/api/audio/[id]/route";

const { objects, sign } = vi.hoisted(() => ({
  objects: new Map<string, Record<string, unknown>>(), sign: vi.fn(async () => "https://s3.us-east-005.backblazeb2.com/test"),
}));
vi.mock("@/lib/b2-audio", () => ({ b2PlaybackUrl: sign }));
vi.mock("@/lib/firebase/admin", () => ({ getFirebaseAdmin: () => ({
  firestore: { collection: (collection: string) => ({ doc: (id: string) => ({ get: async () => ({
    data: () => objects.get(`${collection}/${id}`),
    get: (field: string) => objects.get(`${collection}/${id}`)?.[field],
  }) }) }) },
}) }));
const key = "pod/audio/b640090d-a209-4da1-ad53-de13b336e924.mp3";
const episode = { podcastId: "pod", playlistId: "play1", title: "Song", description: "Song", duration: 1, episodeNumber: 1, order: 1, publishedAt: "2026-12-20T00:00:00.000Z", status: "published" };
const get = (id: string) => GET(new Request("https://example.invalid/"), { params: Promise.resolve({ id }) });

beforeEach(() => { objects.clear(); sign.mockClear(); });

describe("B2 audio rollout", () => {
  it("uses audio MIME types and derives only legitimate B2 regions", () => {
    expect(audioType("original.MP3")).toEqual({ extension: "mp3", contentType: "audio/mpeg" });
    expect(audioType("intro.exe")).toBeNull();
    expect(audioType("toString")).toBeNull();
    expect(b2Host("us-east-005")).toBe("https://s3.us-east-005.backblazeb2.com");
    expect(b2Host("us-east-005.evil.invalid")).toBeNull();
    expect(audioKeyPattern.test(key)).toBe(true);
    expect(audioKeyPattern.test("../user-upload.mp3")).toBe(false);
  });
  it("keeps legacy Cloudinary and date fields and rejects forged local references", () => {
    expect(episodeSchema.safeParse({ ...episode, audioUrl: "https://res.cloudinary.com/demo/a.mp3" }).success).toBe(true);
    expect(episodeSchema.safeParse({ ...episode, audioUrl: "/api/audio/test" }).success).toBe(false);
    expect(episodeSchema.safeParse({ ...episode, audioUrl: "/api/audio/test", b2AudioKey: key }).success).toBe(true);
    expect(playlistSchema.parse({ ...episode, playlistDate: "2026-12-20" }).playlistDate).toBe("2026-12-20");
  });
  it("does not sign a draft episode or an episode in a draft playlist", async () => {
    objects.set("episodes/e", { playlistId: "p", b2AudioKey: key, status: "draft" });
    objects.set("playlists/p", { status: "published" });
    expect((await get("e")).status).toBe(404);
    objects.set("episodes/e", { playlistId: "p", b2AudioKey: key, status: "published" });
    objects.set("playlists/p", { status: "draft" });
    expect((await get("e")).status).toBe(404);
    expect(sign).not.toHaveBeenCalled();
  });
  it("returns a non-cacheable playback redirect for a published B2 song only", async () => {
    objects.set("episodes/e", { playlistId: "p", b2AudioKey: key, status: "published" });
    objects.set("playlists/p", { status: "published" });
    const result = await get("e");
    expect(result.status).toBe(307);
    expect(result.headers.get("cache-control")).toMatch(/no-store/);
    expect(sign).toHaveBeenCalledExactlyOnceWith(key);
    expect((await get("../e")).status).toBe(404);
  });
});
