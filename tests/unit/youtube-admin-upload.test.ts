import { afterEach, describe, expect,it, vi } from "vitest";
import { resumeOffset, uploadYoutubeUnlisted, validateYoutubeUploadSession } from "@/lib/youtube-admin-upload";
import { assertYoutubeFile, isYoutubeVideo, maxYoutubeAudioBytes, prepareYoutubeVideo, youtubeAudioEncodingArgs } from "@/lib/youtube-audio-video";
import { episodeSchema } from "@/lib/schemas";
import { makeOfflinePlaylist } from "@/lib/offline-playlist";
const sessionUrl="https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=synthetic";
const base={id:"episode",podcastId:"podcast",playlistId:"playlist",title:"Test",description:"Test",audioUrl:"",youtubeVideoId:"synthetic01",duration:10,episodeNumber:1,order:1,publishedAt:"2026-12-27T00:00:00Z",status:"published" as const};
afterEach(()=>vi.unstubAllGlobals());
describe("YouTube admin upload isolation",()=>{
  it("accepts an exclusive video source; never lets it masquerade as a raw audio URL",()=>{
    expect(episodeSchema.safeParse(base).success).toBe(true);
    expect(episodeSchema.safeParse({...base,audioUrl:"https://example.invalid/audio.mp3"}).success).toBe(false);
    expect(episodeSchema.safeParse({...base,youtubeVideoId:undefined,audioUrl:"https://www.youtube.com/watch?v=synthetic01"}).success).toBe(false);
    expect(episodeSchema.safeParse({...base,youtubeVideoId:undefined}).success).toBe(false);
    expect(makeOfflinePlaylist({id:"playlist",title:"Playlist"},[base]).tracks).toEqual([]);
  });
  it("accepts known audio and video files with bounded conversion",()=>{
    const file=new File(["audio"],"demo.mp3",{type:"audio/mpeg"});
    assertYoutubeFile(file);
    expect(isYoutubeVideo(file)).toBe(false);
    expect(isYoutubeVideo(new File(["video"],"demo.mp4",{type:"video/mp4"}))).toBe(true);
    expect(()=>assertYoutubeFile({name:"big.mp3",size:maxYoutubeAudioBytes+1,type:"audio/mpeg"})).toThrow();
    expect(youtubeAudioEncodingArgs).toContain("-shortest");
    expect(youtubeAudioEncodingArgs).toContain("aac");
  });
  it("validates Google's upload host and offsets",()=>{
    expect(validateYoutubeUploadSession(sessionUrl)).toBe(sessionUrl);
    expect(()=>validateYoutubeUploadSession("https://example.invalid/upload/youtube/v3/videos?upload_id=secret")).toThrow();
    expect(()=>validateYoutubeUploadSession("https://www.googleapis.com.evil.invalid/upload/youtube/v3/videos?upload_id=secret")).toThrow();
    expect(resumeOffset("bytes=0-3",10)).toBe(4);
    expect(()=>resumeOffset("bytes=0-400",10)).toThrow();
  });
  it("performs exactly one unlisted start and returns provider ID after completion",async()=>{
    const fetcher=vi.fn().mockResolvedValueOnce(new Response("",{headers:{Location:sessionUrl}}))
      .mockResolvedValueOnce(new Response(null,{status:308}))
      .mockResolvedValueOnce(Response.json({id:"synthetic01"}));
    vi.stubGlobal("fetch",fetcher);
    const progress=vi.fn();
    const id=await uploadYoutubeUnlisted({file:new File(["test"],"video.mp4",{type:"video/mp4"}),title:"Owned podcast",description:"Fixture",token:"synthetic-token",signal:new AbortController().signal,progress,onSession:vi.fn()});
    expect(id).toBe("synthetic01");
    expect(JSON.parse(fetcher.mock.calls[0][1].body).status).toEqual({privacyStatus:"unlisted",selfDeclaredMadeForKids:false,embeddable:true});
    expect(fetcher.mock.calls[2][1].headers["Content-Range"]).toBe("bytes 0-3/4");
    expect(progress).toHaveBeenLastCalledWith(100);
    expect(fetcher.mock.calls.filter(([,init])=>init.method==="POST")).toHaveLength(1);
  });
  it("resumes an interrupted upload by querying the existing session, not a fresh POST",async()=>{
    const file=new File(["0123456789"],"video.mp4",{type:"video/mp4"});
    const fetcher=vi.fn().mockResolvedValueOnce(new Response(null,{status:308,headers:{Range:"bytes=0-3"}})).mockResolvedValueOnce(Response.json({id:"synthetic01"}));
    vi.stubGlobal("fetch",fetcher);
    await uploadYoutubeUnlisted({file,title:"Owned podcast",description:"Fixture",token:"synthetic-token",signal:new AbortController().signal,progress:vi.fn(),session:{url:sessionUrl,file,offset:0},onSession:vi.fn()});
    expect(fetcher.mock.calls[0][1].headers["Content-Range"]).toBe("bytes */10");
    expect(fetcher.mock.calls[1][1].headers["Content-Range"]).toBe("bytes 4-9/10");
    expect(fetcher.mock.calls.every(([,init])=>init.method==="PUT")).toBe(true);
  });
});

it("a prepared video bypasses conversion and retains the exact file object",async()=>{
 const file=new File(["video"],"my-video.mp4",{type:"video/mp4"});
 expect(await prepareYoutubeVideo(file,"Owned video",undefined,new AbortController().signal,vi.fn())).toBe(file);
});
it("recovers a dropped chunk using the same upload session and never starts a duplicate",async()=>{
 const file=new File(["test"],"video.mp4",{type:"video/mp4"});
 const fetcher=vi.fn().mockResolvedValueOnce(new Response("",{headers:{Location:sessionUrl}})).mockResolvedValueOnce(new Response(null,{status:308})).mockRejectedValueOnce(new Error("connection reset")).mockResolvedValueOnce(new Response(null,{status:308})).mockResolvedValueOnce(Response.json({id:"synthetic01"}));
 vi.stubGlobal("fetch",fetcher);
 expect(await uploadYoutubeUnlisted({file,title:"Owned video",description:"Fixture",token:"token",signal:new AbortController().signal,progress:vi.fn(),onSession:vi.fn()})).toBe("synthetic01");
 expect(fetcher.mock.calls.filter(([,init])=>init.method==="POST")).toHaveLength(1);
 expect(fetcher.mock.calls[3][1].headers["Content-Range"]).toBe("bytes */4");
});
