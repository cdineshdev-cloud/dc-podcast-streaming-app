// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ requireAdmin: vi.fn(), read: vi.fn(), write: vi.fn(), collection: vi.fn(), doc: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ requireAdmin: mocks.requireAdmin }));
vi.mock("@/lib/firebase/admin", () => ({ getFirebaseAdmin: () => ({ firestore: { collection: mocks.collection } }) }));

import { parseYoutubeVideo } from "@/lib/youtube-link";
import { GET, POST } from "@/app/api/youtube/route";
import { GET as adminGet, POST as adminPost } from "@/app/api/admin/youtube-visibility/route";

const origin = "https://pod.example.invalid", id = "synthetic01", fakeKey = "fake-metadata-key", contact = "privacy@example.invalid";
const fetchMock = vi.fn();
const request = (data: unknown, from = origin, path = "/api/youtube") => new Request(origin + path, { method: "POST", headers: { origin: from, "content-type": "application/json" }, body: JSON.stringify(data) });
const response = (body: unknown) => Response.json(body);
beforeEach(() => {
  vi.resetAllMocks(); vi.stubGlobal("fetch", fetchMock); vi.stubEnv("YOUTUBE_DATA_API_KEY", fakeKey); vi.stubEnv("YOUTUBE_PRIVACY_CONTACT", contact);
  mocks.collection.mockReturnValue({ doc: mocks.doc }); mocks.doc.mockReturnValue({ get: mocks.read, set: mocks.write });
  mocks.read.mockResolvedValue({ get: () => true }); mocks.write.mockResolvedValue(undefined);
  mocks.requireAdmin.mockResolvedValue({ uid: "fake-admin", email: "owner@example.invalid" });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
it("accepts only exact supported video identifiers and HTTPS watch links", () => {
  for (const value of [id, "https://youtube.com/watch?v=" + id, "https://music.youtube.com/watch?v=" + id, "https://youtu.be/" + id, "https://www.youtube.com/shorts/" + id]) expect(parseYoutubeVideo(value)).toBe(id);
  for (const value of ["https://evil.invalid/watch?v=" + id, "https://youtube.com.evil.invalid/watch?v=" + id, "http://youtube.com/watch?v=" + id, "https://user@youtube.com/watch?v=" + id, "https://youtube.com/watch?v=" + id + "&v=abcdefghijk", "https://youtu.be/" + id + "/extra", "javascript:alert(1)", "https://youtube.com/playlist?list=x"]) expect(parseYoutubeVideo(value)).toBeNull();
});
it("default OFF and unavailable storage hide tab, and missing key does not accept API requests", async () => {
  mocks.read.mockResolvedValue({ get: () => undefined });
  expect(await (await GET()).json()).toEqual({ visible: false, available: false });
  expect((await POST(request({ action: "search", query: "Tamil course" }))).status).toBe(404);
  mocks.read.mockRejectedValueOnce(Error("synthetic storage unavailable"));
  expect(await (await GET()).json()).toEqual({ visible: false, available: false });
  mocks.read.mockResolvedValue({ get: () => true }); vi.stubEnv("YOUTUBE_DATA_API_KEY", "");
  expect(await (await GET()).json()).toEqual({ visible: true, available: false });
  expect((await POST(request({ action: "lookup", id }))).status).toBe(503);
  expect(fetchMock).not.toHaveBeenCalled();
});
it("never exposes provider key, rejects cross-origin submissions and malformed query", async () => {
  const availability = await GET();
  expect(availability.headers.get("cache-control")).toContain("no-store");
  expect(await availability.json()).toEqual({ visible: true, available: true, contact });
  expect((await POST(request({ action: "search", query: "Tamil course" }, "https://foreign.invalid"))).status).toBe(403);
  expect((await POST(request({ action: "lookup", id: "not-a-valid-id" }))).status).toBe(400);
  expect((await POST(request({ action: "search", query: "a" }))).status).toBe(400);
  expect(fetchMock).not.toHaveBeenCalled();
});
it("explicit search uses fixed metadata endpoint, bounds results, sends server-only key header and short cache", async () => {
  fetchMock.mockResolvedValueOnce(response({ items: [{ id: { videoId: id }, snippet: { title: "Synthetic தமிழ் &amp; practice", channelTitle: "Fixture channel" } }, { id: { videoId: "synthetic02" }, snippet: { title: "English title, Hindi audio", channelTitle: "Fixture" } }, { id: { videoId: "invalid" }, snippet: { title: "bad" } }] }));
  fetchMock.mockResolvedValueOnce(response({items:[{id,snippet:{defaultAudioLanguage:"ta"}},{id:"synthetic02",snippet:{defaultAudioLanguage:"hi",defaultLanguage:"en"}}]}));
  const first = await POST(request({ action: "search", query: "Synthetic study query" }));
  expect(await first.json()).toEqual({ results: [{ id, title: "Synthetic தமிழ் & practice", channel: "Fixture channel" }] });
  const second = await POST(request({ action: "search", query: "Synthetic study query" }));
  expect(second.status).toBe(200); expect(fetchMock).toHaveBeenCalledTimes(2);
  const [url, options] = fetchMock.mock.calls[0];
  expect(String(url)).toContain("https://www.googleapis.com/youtube/v3/search?");
  expect(url.searchParams.get("maxResults")).toBe("36"); expect(url.searchParams.get("type")).toBe("video");
  expect(String(url)).not.toContain(fakeKey); expect(options.headers["X-Goog-Api-Key"]).toBe(fakeKey);
});
it("fresh video status is required on every lookup; MFK, unknown, blocked and private remain external only", async () => {
  const cases = [
    [{ embeddable: true, madeForKids: false, privacyStatus: "public" }, true],
    [{ embeddable: true, madeForKids: true, privacyStatus: "public" }, false],
    [{ embeddable: true, privacyStatus: "public" }, false],
    [{ embeddable: false, madeForKids: false, privacyStatus: "public" }, false],
    [{ embeddable: true, madeForKids: false, privacyStatus: "private" }, false],
  ] as const;
  for (const [status, approved] of cases) {
    fetchMock.mockResolvedValueOnce(response({ items: [{ id, snippet: { title: "Synthetic video" }, status }] }));
    expect(await (await POST(request({ action: "lookup", id }))).json()).toEqual({ id, title: "Synthetic video", approved });
  }
  expect(fetchMock).toHaveBeenCalledTimes(cases.length);
  for (const [url] of fetchMock.mock.calls) expect(url.pathname).toBe("/youtube/v3/videos");
});
it("Admin toggle is authorized, origin checked, exact setting only, and public getter never writes", async () => {
  mocks.requireAdmin.mockRejectedValueOnce(Error("UNAUTHORIZED"));
  expect((await adminPost(request({ visible: true }, origin, "/api/admin/youtube-visibility"))).status).toBe(401);
  expect((await adminPost(request({ visible: true }, "https://foreign.invalid", "/api/admin/youtube-visibility"))).status).toBe(403);
  expect((await adminPost(request({ visible: "yes" }, origin, "/api/admin/youtube-visibility"))).status).toBe(400);
  expect(mocks.write).not.toHaveBeenCalled();
  expect(await (await adminGet()).json()).toEqual({ visible: true });
  expect(await (await adminPost(request({ visible: false }, origin, "/api/admin/youtube-visibility"))).json()).toEqual({ visible: false });
  expect(mocks.collection).toHaveBeenCalledWith("podPublicSettings"); expect(mocks.doc).toHaveBeenCalledWith("youtube");
  expect(mocks.write).toHaveBeenCalledExactlyOnceWith({ visible: false }, { merge: true });
});


it("recommends current India-relevant interviews across dynamic creators, with no pinned channel IDs",async()=>{
  const dates=[new Date(Date.now()-3600_000).toISOString(),new Date(Date.now()-2*3600_000).toISOString()];
  const ids=["synthetic01","synthetic02"];
  fetchMock.mockImplementation(async (url:URL)=>{
    if(url.pathname==="/youtube/v3/videos"){
      expect(url.searchParams.get("id")!.split(",").sort()).toEqual(ids);
      return response({items:[{id:ids[0],snippet:{defaultAudioLanguage:"en-IN"}},{id:ids[1],snippet:{defaultAudioLanguage:"ta"}}]});
    }
    expect(url.pathname).toBe("/youtube/v3/search");
    expect(url.searchParams.get("regionCode")).toBe("IN");
    expect(url.searchParams.get("videoDuration")).toBe("long");
    expect(url.searchParams.get("channelId")).toBeNull();
    expect(Number.isFinite(Date.parse(url.searchParams.get("publishedAfter")!))).toBe(true);
    const i=url.searchParams.get("relevanceLanguage")==="en"?0:1;
    return response({items:[{id:{videoId:ids[i]},snippet:{title:"Recent learning interview "+i,channelTitle:"Dynamic creator "+i,publishedAt:dates[i]}},{id:{videoId:"synthetic03"},snippet:{title:"Old upload",channelTitle:"Old",publishedAt:"2008-01-01T00:00:00Z"}}]});
  });
  const first=await POST(request({action:"recommendations",query:"featured"}));
  const data=await first.json();
  expect(first.status).toBe(200);
  expect(data.results.map((item:{id:string})=>item.id).sort()).toEqual(ids);
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect((await POST(request({action:"recommendations",query:"featured"}))).status).toBe(200);
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect((await POST(request({action:"recommendations",query:"arbitrary"}))).status).toBe(400);
});
it("short videos use official duration filter, not a separate scrape",async()=>{
  fetchMock.mockResolvedValueOnce(response({items:[]}));
  const r=await POST(request({action:"shorts",query:"short study fixture"}));
  expect(r.status).toBe(200);
  expect(fetchMock.mock.calls[0][0].searchParams.get("videoDuration")).toBe("short");
});


it("explicit Hindi API requires Hindi intent and valid audio metadata; normal suggestions and direct lookup remain separate",async()=>{
  // Fresh isolated module quota, preserving earlier feature suite assertions.
  vi.resetModules();
  const {POST:isolatedPost}=await import("@/app/api/youtube/route");
  const hindi="synthetic02", unknown="synthetic03", urdu="synthetic04";
  expect((await isolatedPost(request({action:"searchHindi",query:"Indian learning"}))).status).toBe(400);
  expect(fetchMock).not.toHaveBeenCalled();
  fetchMock.mockImplementation(async (url:URL)=>response({items:url.pathname.endsWith("/search")
    ? [id,hindi,unknown,urdu].map(videoId=>({id:{videoId},snippet:{title:"English title "+videoId,channelTitle:"Fixture"}}))
    : [{id,snippet:{defaultAudioLanguage:"en"}},{id:hindi,snippet:{defaultAudioLanguage:"hi"}},{id:unknown,snippet:{defaultLanguage:"en"}},{id:urdu,snippet:{defaultAudioLanguage:"ur"}}]}));
  const strict=await isolatedPost(request({action:"search",query:"Hindi habits"}));expect(strict.status).toBe(200);expect((await strict.json()).results.map((item:{id:string})=>item.id)).toEqual([id]);
  const explicit=await isolatedPost(request({action:"searchHindi",query:"Hindi habits"}));expect(explicit.status).toBe(200);expect((await explicit.json()).results.map((item:{id:string})=>item.id)).toEqual([id,hindi]);
  expect(fetchMock).toHaveBeenCalledTimes(4);
  fetchMock.mockResolvedValueOnce(response({items:[{id:hindi,snippet:{title:"Hindi direct fixture",defaultAudioLanguage:"hi"},status:{embeddable:true,madeForKids:false,privacyStatus:"public"}}]}));
  expect(await (await isolatedPost(request({action:"lookup",id:hindi}))).json()).toEqual({id:hindi,title:"Hindi direct fixture",approved:true});
});
