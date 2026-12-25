// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { b2AudioPath } from "@/lib/b2-audio-format";
import { downloadEpisode, getPlayableUrl } from "@/lib/listener-store";

const { db, records } = vi.hoisted(() => {
  const records = new Map<string, unknown>();
  return { records, db: { get: vi.fn(async (_: string, id: string) => records.get(id)), getAll: vi.fn(async () => [...records.values()]), put: vi.fn(async (_: string, value: { episodeId: string }) => records.set(value.episodeId, value)) } };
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
    put: async (request: Request, response: Response) => { entries.set(request.url, new Response(await response.arrayBuffer(), { headers: response.headers })); },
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

it("streams large chunks into one complete cache entry before recording metadata", async () => {
  const entries = new Map<string, Response>();
  let started = false, reads = 0;
  const block = new Uint8Array(1024).fill(5);
  const total = 300 * block.byteLength;
  const reader = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (reads === 300) { controller.close(); return; }
      reads++;
      // The native cache writer must have started long before network EOF.
      if (reads > 2) expect(started).toBe(true);
      controller.enqueue(block);
    },
  });
  vi.stubGlobal("caches", { open: async () => ({
    put: async (request: Request, response: Response) => {
      started = true;
      expect(records.size).toBe(0);
      const bytes = await response.arrayBuffer();
      expect(bytes.byteLength).toBe(total);
      entries.set(request.url, new Response(bytes, { headers: response.headers }));
      expect(records.size).toBe(0);
    },
    match: async (request: Request) => entries.get(request.url)?.clone(),
  }) });
  const fetcher = vi.fn(async () => new Response(reader, { headers: { "Content-Type": "audio/wav", "Content-Length": String(total) } }));
  vi.stubGlobal("fetch", fetcher);
  const input = { episodeId: "stream", title: "Synthetic", audioUrl: "https://pod.example.invalid/stream.wav" };
  const progress: number[] = [];
  const record = await downloadEpisode(input, undefined, (value) => progress.push(value));
  expect(record.size).toBe(total);
  expect(progress.at(-1)).toBe(100);
  expect(progress.length).toBeLessThanOrEqual(101);
  expect(progress.slice(0, -1).every((value) => value < 100)).toBe(true);
  expect(new Set(progress).size).toBe(progress.length);
  expect(new Uint8Array(await entries.get(input.audioUrl)!.clone().arrayBuffer()).every((byte) => byte === 5)).toBe(true);
  expect(await downloadEpisode(input)).toEqual(record);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(entries.size).toBe(1);
});

it("keeps the old cached revision after a truncated, cancelled or metadata-failed replacement", async () => {
  const old = "https://pod.example.invalid/old.wav", replacement = "https://pod.example.invalid/new.wav";
  const oldRecord = { episodeId: "episode", audioUrl: old, title: "Old", size: 3, downloadedAt: "2020-01-01", status: "complete" };
  records.set(oldRecord.episodeId, oldRecord);
  const entries = new Map([[old, new Response(new Uint8Array([7, 8, 9]), { headers: { "Content-Type": "audio/wav" } })]]);
  const remove = vi.fn(async (request: Request) => entries.delete(request.url));
  vi.stubGlobal("caches", { open: async () => ({
    put: async (request: Request, response: Response) => { entries.set(request.url, new Response(await response.arrayBuffer(), { headers: response.headers })); },
    delete: remove,
  }) });
  const input = { episodeId: "episode", audioUrl: replacement, title: "New" };
  const fetcher = vi.fn()
    .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": "audio/wav", "Content-Length": "4" } }))
    .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": "audio/wav", "Content-Length": "3" } }))
    .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": "audio/wav", "Content-Length": "3" } }));
  vi.stubGlobal("fetch", fetcher);
  await expect(downloadEpisode(input)).rejects.toThrow("Incomplete audio download");
  const cancel = new AbortController();
  await expect(downloadEpisode(input, cancel.signal, () => cancel.abort())).rejects.toThrow();
  expect(records.get("episode")).toEqual(oldRecord);
  expect([...entries.keys()]).toEqual([old]);
  db.put.mockRejectedValueOnce(new Error("Synthetic metadata failure"));
  await expect(downloadEpisode(input)).rejects.toThrow("Synthetic metadata failure");
  expect(records.get("episode")).toEqual(oldRecord);
  expect([...entries.keys()]).toEqual([old]);
  expect(remove).toHaveBeenCalledWith(expect.objectContaining({ url: replacement }));
});

it("allows decoded HTTP encoding and reports unknown-length progress honestly", async () => {
  const cache = { put: vi.fn(async (_: Request, response: Response) => { await response.arrayBuffer(); }) };
  vi.stubGlobal("caches", { open: async () => cache });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3, 4, 5]), { headers: { "Content-Type": "audio/wav", "Content-Encoding": "gzip", "Content-Length": "3" } }))
    .mockResolvedValueOnce(new Response(new Uint8Array([7, 8, 9]), { headers: { "Content-Type": "audio/wav" } })));
  const base = "https://pod.example.invalid/";
  expect((await downloadEpisode({ episodeId: "gzip", title: "Decoded", audioUrl: base + "gzip" })).size).toBe(5);
  const progress: number[] = [];
  expect((await downloadEpisode({ episodeId: "unknown", title: "Unknown", audioUrl: base + "unknown" }, undefined, (p) => progress.push(p))).size).toBe(3);
  expect(progress).toEqual([0, 100]);
});
