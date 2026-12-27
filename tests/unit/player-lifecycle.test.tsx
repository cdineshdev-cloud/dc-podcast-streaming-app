import { useEffect } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Episode } from "@/types/podcast";

const store = vi.hoisted(() => ({ getPlayableUrl:vi.fn(), getEpisodeStates:vi.fn(), getEpisodeState:vi.fn(), getDownloads:vi.fn(), getPreference:vi.fn(), saveProgress:vi.fn(), setReaction:vi.fn(), setPreference:vi.fn(), downloadEpisode:vi.fn() }));
vi.mock("@/lib/listener-store", () => ({ ...store, removeDownload:vi.fn() }));
import { claimYoutube, releaseYoutube, registerYoutubeStop, subscribePodAudioIntent } from "@/lib/media-focus";
import { PlayerProvider, usePlayer, usePlayerProgress } from "@/components/player/player-provider";

const a = { id:"a", title:"Episode A", audioUrl:"https://pod.invalid/a.mp3", duration:400 } as Episode;
const b = { id:"b", title:"Episode B", audioUrl:"https://pod.invalid/b.mp3", duration:30 } as Episode;
const queue = [a,b];
let listRenders = 0;

function Buttons() {
  const player = usePlayer();
  listRenders++;
  return <><button onClick={() => void player.playEpisode(a,queue)}>Audio A</button><button onClick={() => void player.playEpisode(b,queue)}>Audio B</button><button onClick={() => void player.playEpisode(b,[b])}>Solo B</button><button onClick={() => void player.togglePlay()}>Toggle</button><button onClick={() => player.setSleepTimer(15)}>Sleep 15</button><button onClick={() => player.setSleepTimer(30)}>Sleep 30</button><button onClick={() => player.setSleepTimer(null)}>Cancel sleep</button><output data-testid="sleep">{String(player.sleepTimer)}</output><span>{player.current?.title}</span><output data-testid="loading">{String(player.loading)}</output>{player.playbackError ? <p>{player.playbackError}</p> : null}</>;
}

function Clock() {
  const { currentTime } = usePlayerProgress();
  return <output data-testid="clock">{currentTime}</output>;
}

beforeEach(() => {
  vi.resetAllMocks(); listRenders=0;
  store.getEpisodeStates.mockResolvedValue([]);
  store.getDownloads.mockResolvedValue([]);
  store.getPreference.mockImplementation(async (_, fallback) => fallback);
  store.getEpisodeState.mockResolvedValue(undefined);
  store.getPlayableUrl.mockImplementation(async (url) => ({ url, revoke:false }));
  store.saveProgress.mockResolvedValue(false);
  vi.spyOn(HTMLMediaElement.prototype,"load").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype,"pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype,"play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype,"currentSrc","get").mockImplementation(function(this: HTMLMediaElement){return this.src;});
  vi.spyOn(HTMLMediaElement.prototype,"readyState","get").mockReturnValue(4);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function open() {
  const ui=render(<PlayerProvider><Buttons/><Clock/></PlayerProvider>);
  await act(async () => {});
  return ui.container.querySelector("audio")!;
}

it("keeps the latest track when an earlier source resolves late", async () => {
  let resolveA!: (value: {url:string;revoke:boolean})=>void;
  store.getPlayableUrl.mockImplementationOnce(() => new Promise(resolve => { resolveA=resolve; }));
  const audio=await open();
  fireEvent.click(screen.getByText("Audio A"));
  fireEvent.click(screen.getByText("Audio B"));
  await act(async()=>{});
  expect(audio.src).toBe(b.audioUrl);
  await act(async()=>resolveA({url:a.audioUrl,revoke:false}));
  expect(screen.getByText("Episode B")).toBeVisible();
  expect(audio.src).toBe(b.audioUrl);
  expect(audio.play).toHaveBeenCalledTimes(1);
});

it("resets progress per track, saves a backward seek, and keeps the catalog off the time ticks", async () => {
  const audio=await open();
  await act(async()=>{fireEvent.click(screen.getByText("Audio A"));});
  audio.currentTime=325;fireEvent.timeUpdate(audio);
  expect(store.saveProgress).toHaveBeenCalledWith("a",325,400,false);
  await act(async()=>{fireEvent.click(screen.getByText("Audio B"));});
  audio.currentTime=7;fireEvent.timeUpdate(audio);
  expect(store.saveProgress).toHaveBeenCalledWith("b",7,30,false);
  audio.currentTime=2;fireEvent.seeked(audio);
  expect(store.saveProgress).toHaveBeenCalledWith("b",2,30,false);
  const renders=listRenders;
  audio.currentTime=3;fireEvent.timeUpdate(audio);
  audio.currentTime=4;fireEvent.timeUpdate(audio);
  expect(screen.getByTestId("clock")).toHaveTextContent("4");
  expect(listRenders).toBe(renders);
  audio.currentTime=30;fireEvent.ended(audio);
  expect(store.saveProgress).toHaveBeenCalledWith("b",30,30,true);
});

it("can cancel a pending play and surfaces a normal playback failure", async () => {
  let finish!: (value:{url:string;revoke:boolean})=>void;
  store.getPlayableUrl.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const audio=await open();
  fireEvent.click(screen.getByText("Audio A"));
  fireEvent.click(screen.getByText("Toggle"));
  await act(async()=>finish({url:a.audioUrl,revoke:false}));
  expect(audio.play).not.toHaveBeenCalled();
  vi.mocked(audio.play).mockRejectedValueOnce(new DOMException("Playback failed","NotSupportedError"));
  await act(async()=>{fireEvent.click(screen.getByText("Toggle"));});
  expect(screen.getByText(/Couldn’t play/)).toBeVisible();
});

it("ignores a brief seek wait but still reports sustained buffering", async () => {
  const audio = await open();
  await act(async () => { fireEvent.click(screen.getByText("Audio A")); });
  fireEvent.playing(audio);
  vi.useFakeTimers();
  try {
    const ready = vi.spyOn(audio, "readyState", "get").mockReturnValue(2);
    fireEvent.waiting(audio);
    act(() => vi.advanceTimersByTime(150));
    expect(screen.getByTestId("loading")).toHaveTextContent("false");
    ready.mockReturnValue(4);
    fireEvent.seeked(audio);
    act(() => vi.advanceTimersByTime(300));
    expect(screen.getByTestId("loading")).toHaveTextContent("false");
    ready.mockReturnValue(2);
    fireEvent.waiting(audio);
    act(() => vi.advanceTimersByTime(300));
    expect(screen.getByTestId("loading")).toHaveTextContent("true");
    fireEvent.playing(audio);
    expect(screen.getByTestId("loading")).toHaveTextContent("false");
  } finally { vi.useRealTimers(); }
});

it("reconciles an expired sleep timer on visibility and active media even when its callback was deferred", async () => {
  const audio = await open();
  await act(async () => { fireEvent.click(screen.getByText("Audio A")); });
  fireEvent.playing(audio);
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    fireEvent.click(screen.getByText("Sleep 15"));
    expect(screen.getByTestId("sleep")).toHaveTextContent("15");
    vi.mocked(audio.pause).mockClear();
    // setSystemTime changes the wall clock without firing relative timers:
    // model a browser that defers callbacks while the page is suspended.
    vi.setSystemTime(new Date("2026-01-01T00:16:00Z"));
    fireEvent(document, new Event("visibilitychange"));
    expect(audio.pause).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("sleep")).toHaveTextContent("null");

    fireEvent.click(screen.getByText("Sleep 15"));
    vi.setSystemTime(new Date("2026-01-01T00:32:00Z"));
    fireEvent.timeUpdate(audio);
    expect(audio.pause).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("sleep")).toHaveTextContent("null");
  } finally { vi.useRealTimers(); }
});

it("does not stop playback from a cancelled or superseded sleep timer", async () => {
  const audio = await open();
  await act(async () => { fireEvent.click(screen.getByText("Audio A")); });
  fireEvent.playing(audio);
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    fireEvent.click(screen.getByText("Sleep 15"));
    fireEvent.click(screen.getByText("Sleep 30"));
    vi.mocked(audio.pause).mockClear();
    act(() => vi.advanceTimersByTime(15 * 60_000));
    expect(audio.pause).not.toHaveBeenCalled();
    expect(screen.getByTestId("sleep")).toHaveTextContent("30");
    fireEvent.click(screen.getByText("Cancel sleep"));
    act(() => vi.advanceTimersByTime(20 * 60_000));
    fireEvent(document, new Event("visibilitychange"));
    expect(audio.pause).not.toHaveBeenCalled();
    expect(screen.getByTestId("sleep")).toHaveTextContent("null");

    // The normal relative timer works even if the system's wall clock moves
    // backwards after selection; it must not schedule an unexpected extra wait.
    fireEvent.click(screen.getByText("Sleep 15"));
    vi.setSystemTime(new Date("2025-12-31T23:00:00Z"));
    act(() => vi.advanceTimersByTime(15 * 60_000));
    expect(audio.pause).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("sleep")).toHaveTextContent("null");
  } finally { vi.useRealTimers(); }
});


it("registers only available media-session queue actions, including same-track queue changes", async () => {
  const actions = new Map<MediaSessionAction, MediaSessionActionHandler | null>();
  const session = { metadata: null as MediaMetadata | null, playbackState:"none", setPositionState:vi.fn(), setActionHandler: vi.fn((action: MediaSessionAction, handler: MediaSessionActionHandler | null) => actions.set(action, handler)) };
  const previousSession = Object.getOwnPropertyDescriptor(navigator, "mediaSession");
  class TestMetadata { constructor(public readonly data: MediaMetadataInit) {} }
  vi.stubGlobal("MediaMetadata", TestMetadata);
  Object.defineProperty(navigator, "mediaSession", { configurable: true, value: session });
  try {
    const audio = await open();
    await act(async () => { fireEvent.click(screen.getByText("Audio A")); });
    expect(actions.get("previoustrack")).toBeNull();
    expect(actions.get("nexttrack")).toBeTypeOf("function");
    for (const action of ["play", "pause", "seekbackward", "seekforward", "seekto"] as const) expect(actions.get(action)).toBeTypeOf("function");
    await act(async () => { actions.get("nexttrack")?.({ action: "nexttrack" }); });
    expect(audio.src).toBe(b.audioUrl);
    expect(screen.getByText("Episode B")).toBeVisible();
    expect(actions.get("previoustrack")).toBeTypeOf("function");
    expect(actions.get("nexttrack")).toBeNull();
    await act(async () => { fireEvent.click(screen.getByText("Solo B")); });
    expect(audio.src).toBe(b.audioUrl);
    expect(actions.get("previoustrack")).toBeNull();
    expect(actions.get("nexttrack")).toBeNull();
    await act(async () => { fireEvent.click(screen.getByText("Audio B")); });
    expect(actions.get("previoustrack")).toBeTypeOf("function");
    expect(actions.get("nexttrack")).toBeNull();
    await act(async () => { actions.get("previoustrack")?.({ action: "previoustrack" }); });
    expect(audio.src).toBe(a.audioUrl);
    expect(actions.get("previoustrack")).toBeNull();
    expect(actions.get("nexttrack")).toBeTypeOf("function");
    Object.defineProperty(audio,"duration",{configurable:true,value:400});
    fireEvent.loadedMetadata(audio);
    fireEvent.playing(audio);
    audio.currentTime=10;
    fireEvent.timeUpdate(audio);
    expect(session.playbackState).toBe("playing");
    expect(session.setPositionState).toHaveBeenLastCalledWith({duration:400,position:10,playbackRate:1});
    // Visibility changes checkpoint active Pod audio, not pause it. A media
    // notification remains able to pause or resume the real audio instance.
    const beforePause=vi.mocked(audio.pause).mock.calls.length;
    fireEvent(document,new Event("visibilitychange"));
    expect(vi.mocked(audio.pause).mock.calls.length).toBe(beforePause);
    act(()=>claimYoutube());
    expect(session.metadata).toBeNull();
    expect([...actions.values()].every(handler=>handler===null)).toBe(true);
    expect(session.playbackState).toBe("none");
    act(()=>releaseYoutube());
    expect(session.metadata).not.toBeNull();
    cleanup();
    expect([...actions.values()].every(handler => handler === null)).toBe(true);
    expect(session.metadata).toBeNull();
  } finally {
    cleanup();
    if (previousSession) Object.defineProperty(navigator, "mediaSession", previousSession);
    else Reflect.deleteProperty(navigator, "mediaSession");
    vi.unstubAllGlobals();
  }
});


it("aborts a pending download, does not advertise offline readiness, and permits retry", async () => {
  let signal: AbortSignal | undefined;
  store.downloadEpisode.mockImplementationOnce((_input, passed: AbortSignal) => {
    signal = passed;
    return new Promise((_resolve, reject) => passed.addEventListener("abort", () => reject(passed.reason), {once:true}));
  });
  function Downloads() {
    const player = usePlayer();
    return <><button onClick={() => void player.download(a)}>Download</button><button onClick={() => player.cancelDownload(a.id)}>Cancel download</button><output data-testid="done">{player.downloads.length}</output><p>{player.downloadErrors[a.id]}</p></>;
  }
  render(<PlayerProvider embedded><Downloads/></PlayerProvider>);
  await act(async()=>{});
  await act(async()=>{fireEvent.click(screen.getByText("Download", {exact:true}));});
  await act(async()=>{fireEvent.click(screen.getByText("Cancel download", {exact:true}));});
  expect(signal?.aborted).toBe(true);
  expect(screen.getByTestId("done")).toHaveTextContent("0");
  expect(screen.getByText("Download canceled. Tap Download to retry.")).toBeVisible();
  store.downloadEpisode.mockResolvedValueOnce({episodeId:a.id,audioUrl:a.audioUrl,title:a.title,downloadedAt:"2026-12-27",size:12,status:"complete"});
  await act(async()=>{fireEvent.click(screen.getByText("Download", {exact:true}));});
  expect(screen.getByTestId("done")).toHaveTextContent("1");
  expect(store.downloadEpisode).toHaveBeenCalledTimes(2);
});


it("stops the previous video synchronously before a user starts Pod audio", async () => {
  const audio = await open();
  const order:string[]=[];
  const unregister=registerYoutubeStop(()=>order.push("video destroyed"));
  const unsubscribe=subscribePodAudioIntent(()=>order.push("audio intent"));
  claimYoutube();
  vi.spyOn(HTMLMediaElement.prototype,"play").mockImplementation(async()=>{order.push("audio play")});
  try{
    fireEvent.click(screen.getByRole("button",{name:"Audio A"}));
    await act(async()=>{});
    expect(order.slice(0,3)).toEqual(["video destroyed","audio intent","audio play"]);
    expect(audio.src).toContain("a.mp3");
  }finally{unregister();unsubscribe();}
});


it("enforces updated availability even through an old queue object and retains stored copies", async () => {
  const track = {...a, playlistId:"restricted-pl"};
  const playlist = { id:"restricted-pl", podcastId:"fixture", title:"Synthetic", description:"Synthetic", accent:"blue", episodeCount:1, order:1, status:"published" as const };
  let instance!: ReturnType<typeof usePlayer>;
  function Probe() { const value=usePlayer(); useEffect(()=>{ instance=value; },[value]); return null; }
  localStorage.removeItem("pod-online-only-policy-v1");
  const ui=render(<PlayerProvider><Probe/></PlayerProvider>);
  await act(async()=>{});
  act(()=>instance.updateAvailability([{...playlist, availability:"online-only"}],[track]));
  expect(instance.canDownload(track)).toBe(false);
  await act(async()=>{expect(await instance.download(track)).toBe(false);});
  expect(store.downloadEpisode).not.toHaveBeenCalled();
  await act(async()=>{await instance.playEpisode(track,[track]);});
  expect(store.getPlayableUrl).not.toHaveBeenCalled();
  expect(ui.container.querySelector("audio")?.src).toBe(track.audioUrl);
  act(()=>instance.updateAvailability([],[]));
  expect(instance.isOnlineOnly(track)).toBe(true);
  act(()=>instance.updateAvailability([{...playlist, availability:"online-offline"}],[track]));
  expect(instance.canDownload(track)).toBe(true);
  localStorage.removeItem("pod-online-only-policy-v1");
});

it("dismisses an unresolved source without starting late audio, and starts a fresh queue on next selection", async () => {
  let resolveA!: (value:{url:string;revoke:boolean})=>void;
  store.getPlayableUrl.mockImplementationOnce(()=>new Promise(resolve=>{resolveA=resolve;}));
  let player!: ReturnType<typeof usePlayer>;
  function Probe() { const value=usePlayer();useEffect(()=>{player=value;},[value]);return null; }
  const ui=render(<PlayerProvider><Probe/></PlayerProvider>);
  await act(async()=>{});
  act(()=>{void player.playEpisode(a,queue);});
  expect(player.current?.id).toBe(a.id);
  act(()=>player.dismiss());
  expect(player.current).toBeNull();
  expect(player.queue).toEqual([]);
  await act(async()=>resolveA({url:a.audioUrl,revoke:false}));
  const audio=ui.container.querySelector("audio")!;
  expect(audio.getAttribute("src")).toBeNull();
  expect(audio.play).not.toHaveBeenCalled();
  expect(store.downloadEpisode).not.toHaveBeenCalled();
  await act(async()=>{await player.playEpisode(b);});
  expect(player.current?.id).toBe(b.id);
  expect(player.queue.map(item=>item.id)).toEqual([b.id]);
  expect(audio.src).toBe(b.audioUrl);
});
