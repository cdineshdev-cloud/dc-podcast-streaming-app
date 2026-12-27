import {dispatchVideoRemote,setVideoPanelActive,setVideoRemote} from "../../src/lib/youtube-remote";
import { describe, expect, it } from "vitest";
import { isStudyDesktopEmbedDocument, makeStudyDesktopPodState, readStudyDesktopParentMessage, STUDY_DESKTOP_EMBED_PATH, STUDY_DESKTOP_ORIGIN } from "../../src/lib/study-desktop-embed";

describe("Study Desktop listener boundary", () => {
  const request = { pathname: STUDY_DESKTOP_EMBED_PATH, search: "", method: "GET", headers: new Headers() };
  it("allows only the exact listener document", () => {
    expect(isStudyDesktopEmbedDocument(request)).toBe(true);
    expect(isStudyDesktopEmbedDocument({ ...request, method: "HEAD" })).toBe(true);
    for (const pathname of ["/", "/admin", "/api/auth", "/EMBED/STUDY-DESKTOP", STUDY_DESKTOP_EMBED_PATH + "/"]) {
      expect(isStudyDesktopEmbedDocument({ ...request, pathname })).toBe(false);
    }
    expect(isStudyDesktopEmbedDocument({ ...request, search: "?admin=1" })).toBe(false);
    expect(isStudyDesktopEmbedDocument({ ...request, method: "POST" })).toBe(false);
    for (const key of ["rsc", "next-router-state-tree", "next-router-prefetch", "next-router-segment-prefetch", "purpose", "sec-purpose"]) {
      expect(isStudyDesktopEmbedDocument({ ...request, headers: new Headers({ [key]: "prefetch" }) })).toBe(false);
    }
  });
  it("requires the exact parent origin, window and fixed command shape", () => {
    const parent = {};
    const event = { origin: STUDY_DESKTOP_ORIGIN, source: parent };
    const hello = { type: "study-desktop-pod-hello", v: 1 };
    expect(readStudyDesktopParentMessage({ ...event, data: hello }, parent)).toEqual(hello);
    for (const action of ["play", "pause", "previous", "next"]) {
      const data = { type: "study-desktop-pod-command", v: 1, action };
      expect(readStudyDesktopParentMessage({ ...event, data }, parent)).toEqual(data);
      expect(readStudyDesktopParentMessage({ ...event, data: { ...data, url: "https://invalid.example" } }, parent)).toBeNull();
    }
    expect(readStudyDesktopParentMessage({ ...event, origin: STUDY_DESKTOP_ORIGIN + ".invalid.example", data: hello }, parent)).toBeNull();
    expect(readStudyDesktopParentMessage({ ...event, source: {}, data: hello }, parent)).toBeNull();
    expect(readStudyDesktopParentMessage({ ...event, data: { ...hello, action: "play" } }, parent)).toBeNull();
    expect(readStudyDesktopParentMessage({ ...event, data: { type: "study-desktop-pod-command", v: 1, action: "seek" } }, parent)).toBeNull();
    const seek = { type: "study-desktop-pod-command", v: 1, action: "seek", seconds: 10.5 };
    expect(readStudyDesktopParentMessage({ ...event, data: seek }, parent)).toEqual(seek);
    for (const seconds of [-1, NaN, Infinity, 30*24*60*60+1, "10"]) {
      expect(readStudyDesktopParentMessage({ ...event, data: { ...seek, seconds } }, parent)).toBeNull();
    }
    for (const v of [0,2,"1",undefined]) expect(readStudyDesktopParentMessage({ ...event, data: { ...hello, v } }, parent)).toBeNull();
    expect(readStudyDesktopParentMessage({ ...event, data: { ...seek, token: "fake" } }, parent)).toBeNull();
  });
  it("accepts only source-bound video control messages for a bounded playback instance",()=>{
    const parent={},event={origin:STUDY_DESKTOP_ORIGIN,source:parent};
    const command={type:"study-desktop-pod-video-command",v:1,playbackEpoch:123,action:"pause"};
    expect(readStudyDesktopParentMessage({...event,data:command},parent)).toEqual(command);
    const seek={...command,action:"seek",seconds:25};
    expect(readStudyDesktopParentMessage({...event,data:seek},parent)).toEqual(seek);
    for(const playbackEpoch of [0,-1,1.5,NaN,4294967296,"123",undefined])expect(readStudyDesktopParentMessage({...event,data:{...command,playbackEpoch}},parent)).toBeNull();
    expect(readStudyDesktopParentMessage({...event,data:{...command,type:"study-desktop-pod-command"}},parent)).toBeNull();
    expect(readStudyDesktopParentMessage({...event,data:{...command,seconds:25}},parent)).toBeNull();
    expect(readStudyDesktopParentMessage({...event,data:{...command,videoId:"test"}},parent)).toBeNull();
  });
  it("routes only an activated matching visible video and never a generic audio command",()=>{
    const actions:string[]=[];
    const state={...makeStudyDesktopPodState({playing:true,current:{id:"fixture",title:"Fixture"},queue:[],currentTime:10,duration:40}),type:"study-desktop-pod-video-state" as const,playbackEpoch:123,rate:1,rates:[1]};
    setVideoPanelActive(true);
    setVideoRemote({state,command:message=>actions.push(message.action)});
    try{
      const message={type:"study-desktop-pod-video-command" as const,v:1 as const,playbackEpoch:123,action:"play" as const};
      expect(dispatchVideoRemote(message,false)).toBe(false);
      expect(dispatchVideoRemote({...message,playbackEpoch:124},true)).toBe(false);
      expect(dispatchVideoRemote({type:"study-desktop-pod-command",v:1,action:"play"},true)).toBe(false);
      expect(dispatchVideoRemote({...message,action:"pause"},false)).toBe(true);
      expect(dispatchVideoRemote(message,true)).toBe(true);
      setVideoRemote(null);
      expect(dispatchVideoRemote(message,true)).toBe(false);
      expect(actions).toEqual(["pause","play"]);
    }finally{setVideoPanelActive(false);}
  });
  it("reports bounded actual state without IDs, media URLs or bidi/control codes", () => {
    const current = { id: "synthetic-a", title: "\u202e" + "𐐀".repeat(200) };
    const state = makeStudyDesktopPodState({ current, queue: [current, { id: "synthetic-b" }], playing: true, currentTime: 120, duration: 100 });
    expect(state).toEqual({ type: "study-desktop-pod-state", v: 1, playing: true, loading: false, failed: false, hasTrack: true, title: "𐐀".repeat(160), canPrevious: false, canNext: true, canSeek: true, elapsedSeconds: 100, durationSeconds: 100 });
    expect(makeStudyDesktopPodState({ current, queue: [current], playing: false, currentTime: Infinity, duration: NaN })).toMatchObject({ playing: false, elapsedSeconds: 0, durationSeconds: null });
    expect(makeStudyDesktopPodState({ current: null, queue: [], playing: true, currentTime: 5, duration: 10 })).toEqual({ type: "study-desktop-pod-state", v: 1, playing: false, loading: false, failed: false, hasTrack: false, title: "", canPrevious: false, canNext: false, canSeek: false, elapsedSeconds: 0, durationSeconds: null });
  });
});

