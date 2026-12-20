// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { b2AudioPath } from "@/lib/b2-audio-format";
import { downloadEpisode, getPlayableUrl } from "@/lib/listener-store";

const { db, records } = vi.hoisted(() => {
  const records = new Map<string, unknown>();
  return { records, db: { get: vi.fn(async (_: string, id: string) => records.get(id)), put: vi.fn(async (_: string, value: { episodeId: string }) => records.set(value.episodeId, value)) } };
});
vi.mock("idb", () => ({ openDB: async () => db }));
afterEach(() => { vi.unstubAllGlobals(); records.clear(); });

it("plays a downloaded revision with the same stable cache key after the B2 redirect changes", async () => {
  const originalKey = "pod/audio/b640090d-a209-4da1-ad53-de13b336e924.mp3";
  const replacedKey = "pod/audio/138eeb46-a7f5-4572-93e3-dc92ef354047.mp3";
  const origin = "https://pod.example.invalid";
  const url = (key: string) => new URL(b2AudioPath("episode1", key), origin).href;
  const entries = new Map<string, Response>();
  vi.stubGlobal("caches", { open: async () => ({
    put: async (request: Request, response: Response) => { entries.set(request.url, response.clone()); },
    match: async (request: Request) => entries.get(request.url)?.clone(),
  }) });
  const fetcher = vi.fn(async (path: string) => {
    expect(path).toBe(url(originalKey));
    const response = new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": "audio/mpeg", "Content-Length": "3" } });
    Object.defineProperty(response, "url", { value: "https://s3.us-east-005.backblazeb2.com/bucket/song?X-Amz-Signature=expired" });
    return response;
  });
  vi.stubGlobal("fetch", fetcher);
  await downloadEpisode({ episodeId: "episode1", title: "Test tone", audioUrl: url(originalKey) });
  fetcher.mockRejectedValue(new Error("Offline"));
  const playback = await getPlayableUrl(url(originalKey));
  expect(playback.revoke).toBe(true);
  expect(playback.url).toMatch(/^blob:/);
  URL.revokeObjectURL(playback.url);
  expect(await getPlayableUrl(url(replacedKey))).toEqual({ url: url(replacedKey), revoke: false });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect([...entries.keys()]).toEqual([url(originalKey)]);
});

it("does not mark partial audio or an HTML response as an offline download", async () => {
  const put = vi.fn();
  vi.stubGlobal("caches", { open: async () => ({ put }) });
  const online = vi.fn().mockResolvedValueOnce(new Response("abc", { status:206, headers:{"Content-Type":"audio/mpeg"} }))
    .mockResolvedValueOnce(new Response("<html>temporary error</html>", { status:200, headers:{"Content-Type":"text/html"} }));
  vi.stubGlobal("fetch",online);
  const episode={episodeId:"1",title:"Audio",audioUrl:"https://pod.example.invalid/1.mp3"};
  await expect(downloadEpisode(episode)).rejects.toThrow("206");
  await expect(downloadEpisode(episode)).rejects.toThrow("did not contain audio");
  expect(put).not.toHaveBeenCalled();
  expect(records.has("1")).toBe(false);
});
