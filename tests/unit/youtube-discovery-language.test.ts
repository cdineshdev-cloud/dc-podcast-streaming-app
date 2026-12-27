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
  expect((await latestFeaturedYoutube("synthetic-key")).map(x=>x.id).sort()).toEqual(ids.slice(0,2).sort());
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(fetchMock.mock.calls[2][0].searchParams.get("id").split(",")).toEqual(ids);
  expect((await latestFeaturedYoutube("synthetic-key")).map(x=>x.id).sort()).toEqual(ids.slice(0,2).sort());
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

it("explicit Hindi intent alone can request Hindi audio; generic search/Shorts stay English/Tamil and unknown/Urdu never pass",async()=>{
  mock();
  const {searchYoutube}=await import("@/lib/youtube-data");
  const {hasHindiSearchIntent}=await import("@/lib/youtube-link");
  for(const q of ["Hindi habits","HINDI interviews","हिंदी सीखें"])expect(hasHindiSearchIntent(q)).toBe(true);
  for(const q of ["Indian habits","English habits","தமிழ் பாட்காஸ்ட்","Hindiword","English only, no Hindi","interviews without Hindi"])expect(hasHindiSearchIntent(q)).toBe(false);
  await expect(searchYoutube("generic query","synthetic-key",false,true)).rejects.toThrow("explicit Hindi");
  await expect(searchYoutube("Hindi query","synthetic-key",true,true)).rejects.toThrow("explicit Hindi");
  expect(fetchMock).not.toHaveBeenCalled();
  expect((await searchYoutube("Hindi habits","synthetic-key")).map(x=>x.id)).toEqual(ids.slice(0,2));
  expect((await searchYoutube("Hindi habits","synthetic-key",false,true)).map(x=>x.id)).toEqual([ids[0],ids[1],ids[2],ids[6]]);
  expect(fetchMock.mock.calls[2][0].searchParams.get("relevanceLanguage")).toBe("hi");
  expect((await searchYoutube("Hindi habits","synthetic-key")).map(x=>x.id)).toEqual(ids.slice(0,2));
  expect(fetchMock).toHaveBeenCalledTimes(4);
});
it("strict visible titles exclude non-Latin/non-Tamil letters even if audio is declared English; clear metadata is still required",async()=>{
  vi.stubGlobal("fetch",fetchMock);
  const {searchYoutube}=await import("@/lib/youtube-data");
  fetchMock.mockResolvedValueOnce(Response.json({items:[
    {...snippets[0],snippet:{...snippets[0].snippet,title:"English practice"}},
    {...snippets[1],snippet:{...snippets[1].snippet,title:"தமிழ் practice"}},
    {...snippets[2],snippet:{...snippets[2].snippet,title:"हिंदी practice"}},
    {...snippets[3],snippet:{...snippets[3].snippet,title:"اردو practice"}},
  ]}));
  fetchMock.mockResolvedValueOnce(Response.json({items:ids.slice(0,4).map(id=>({id,snippet:{defaultAudioLanguage:"en"}}))}));
  expect((await searchYoutube("script fixture","synthetic-key")).map(x=>x.id)).toEqual(ids.slice(0,2));
});
it("fresh feed opening mixes language/topic/creator/date in first batch and rerolls the cached provider pool with zero extra provider calls",async()=>{
  const now=Date.now();
  const pool=Array.from({length:24},(_,i)=>({id:{videoId:"fixture"+String(i).padStart(4,"0")},snippet:{title:"Learning fixture "+i,channelTitle:"Creator "+(i%12),channelId:"channel"+(i%12),publishedAt:new Date(now-(i%3===0?2:i%3===1?14:35)*86_400_000).toISOString()}}));
  vi.stubGlobal("fetch",fetchMock);
  fetchMock.mockImplementation(async (url:URL)=>Response.json({items:url.pathname.endsWith("/search")?pool.filter((_,i)=>url.searchParams.get("relevanceLanguage")==="en"?i%2===0:i%2===1):pool.map((r,i)=>({id:r.id.videoId,snippet:{defaultAudioLanguage:i%2===0?"en":"ta"}}))}));
  const {latestFeaturedYoutube}=await import("@/lib/youtube-data");
  const random=vi.spyOn(Math,"random").mockReturnValue(.99);
  try {
    const first=await latestFeaturedYoutube("synthetic-key");random.mockReturnValue(0);
    const second=await latestFeaturedYoutube("synthetic-key");
    expect(first.map(x=>x.id).sort()).toEqual(second.map(x=>x.id).sort());
    expect(first).toHaveLength(24);expect(first[0].id).not.toBe(second[0].id);
    for(const batch of [first.slice(0,12),second.slice(0,12)]){
      expect(new Set(batch.map(x=>x.channel)).size).toBe(12);
      expect(new Set(batch.map(x=>Number(x.id.slice(-4))%2)).size).toBe(2);
      expect(new Set(batch.map(x=>x.publishedAt)).size).toBe(3);
    }
    expect(fetchMock).toHaveBeenCalledTimes(3);
  }finally{random.mockRestore()}
});
