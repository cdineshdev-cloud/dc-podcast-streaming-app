// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const fetchMock = vi.fn();
afterEach(()=>{vi.unstubAllGlobals(); fetchMock.mockReset(); vi.resetModules();});
const ids = ["english0001","tamil000001","hindi000001","urdu0000001","unknown0001","unknown0002","written0001","missing0001"];
const snippets = ids.map((id,i)=>({id:{videoId:id},snippet:{title:"English title "+i,channelTitle:"Fixture",publishedAt:new Date(Date.now()-1000*i).toISOString()}}));
const languages = [
  {id:ids[0],snippet:{defaultAudioLanguage:"en-IN",defaultLanguage:"en"}},
  {id:ids[1],snippet:{defaultAudioLanguage:"ta-IN"}},
  {id:ids[2],snippet:{defaultAudioLanguage:"hi",defaultLanguage:"en"}},
  {id:ids[3],snippet:{defaultAudioLanguage:"ur",defaultLanguage:"en"}},
  {id:ids[4],snippet:{defaultLanguage:"en"}},
  {id:ids[5],snippet:{defaultAudioLanguage:"und",defaultLanguage:"ta"}},
  {id:ids[6],snippet:{defaultAudioLanguage:"en",defaultLanguage:"hi"}},
];
function mock() {
  vi.stubGlobal("fetch",fetchMock);
  fetchMock.mockImplementation(async(url:URL)=>Response.json({items:url.pathname.endsWith("/search")?snippets:languages}));
}
it("strict discovery and Shorts accept only exact supported default audio language; English title and written language are not proof",async()=>{
  mock();
  const {searchYoutube}=await import("@/lib/youtube-data");
  const filtered=await searchYoutube("learning fixture","synthetic-key",false);
  expect(filtered.map(x=>x.id)).toEqual(ids.slice(0,2));
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls[1][0].searchParams.get("id").split(",")).toEqual(ids);
  expect(fetchMock.mock.calls[1][0].searchParams.get("fields")).toContain("defaultAudioLanguage");
  // Normal typed queries and automated discovery share one verified set.
  expect((await searchYoutube("learning fixture","synthetic-key")).map(x=>x.id)).toEqual(ids.slice(0,2));
  expect((await searchYoutube("learning fixture","synthetic-key",false)).map(x=>x.id)).toEqual(ids.slice(0,2));
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect((await searchYoutube("Tamil habits","synthetic-key",true)).map(x=>x.id)).toEqual(ids.slice(0,2));
  expect(fetchMock.mock.calls[2][0].searchParams.get("videoDuration")).toBe("short");
  expect(fetchMock.mock.calls[2][0].searchParams.get("relevanceLanguage")).toBe("ta");
  expect(fetchMock).toHaveBeenCalledTimes(4);
});
it("both featured searches share one verification batch, remain current and do not admit unknown or Hindi/Urdu metadata",async()=>{
  mock();
  const {latestFeaturedYoutube}=await import("@/lib/youtube-data");
  expect((await latestFeaturedYoutube("synthetic-key")).map(x=>x.id)).toEqual(ids.slice(0,2));
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(fetchMock.mock.calls[2][0].searchParams.get("id").split(",")).toEqual(ids);
  expect((await latestFeaturedYoutube("synthetic-key")).map(x=>x.id)).toEqual(ids.slice(0,2));
  expect(fetchMock).toHaveBeenCalledTimes(3);
});
it("provider verification failure never falls back to unfiltered cards and retries only metadata",async()=>{
  mock();
  const {searchYoutube}=await import("@/lib/youtube-data");
  fetchMock.mockImplementationOnce(async()=>Response.json({items:snippets}));
  fetchMock.mockResolvedValueOnce(new Response(null,{status:503}));
  await expect(searchYoutube("retry fixture","synthetic-key",false)).rejects.toThrow("metadata");
  expect((await searchYoutube("retry fixture","synthetic-key",false)).map(x=>x.id)).toEqual(ids.slice(0,2));
  expect(fetchMock).toHaveBeenCalledTimes(3);
});
