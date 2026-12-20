import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Episode } from "@/types/podcast";

const store = vi.hoisted(() => ({ getPlayableUrl:vi.fn(), getEpisodeStates:vi.fn(), getEpisodeState:vi.fn(), getDownloads:vi.fn(), getPreference:vi.fn(), saveProgress:vi.fn(), setReaction:vi.fn(), setPreference:vi.fn() }));
vi.mock("@/lib/listener-store", () => ({ ...store, downloadEpisode:vi.fn(), removeDownload:vi.fn() }));
import { PlayerProvider, usePlayer, usePlayerProgress } from "@/components/player/player-provider";

const a = { id:"a", title:"Episode A", audioUrl:"https://pod.invalid/a.mp3", duration:400 } as Episode;
const b = { id:"b", title:"Episode B", audioUrl:"https://pod.invalid/b.mp3", duration:30 } as Episode;
const queue = [a,b];
let listRenders = 0;

function Buttons() {
  const player = usePlayer();
  listRenders++;
  return <><button onClick={() => void player.playEpisode(a,queue)}>Audio A</button><button onClick={() => void player.playEpisode(b,queue)}>Audio B</button><button onClick={() => void player.togglePlay()}>Toggle</button><span>{player.current?.title}</span><output data-testid="loading">{String(player.loading)}</output>{player.playbackError ? <p>{player.playbackError}</p> : null}</>;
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
