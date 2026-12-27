import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useYoutubeAvailability } from "@/components/public/youtube-availability";
afterEach(()=>vi.unstubAllGlobals());
it("keeps a known visible tab during connection errors, fails playback closed, and retries",async()=>{
  let resolve!: (response:Response)=>void;
  const fetchMock=vi.fn().mockImplementationOnce(()=>new Promise<Response>(done=>{resolve=done;}));
  vi.stubGlobal("fetch",fetchMock);
  const stop=vi.fn();
  const {result,unmount}=renderHook(()=>useYoutubeAvailability(true,20_000,stop));
  expect(result.current.checking).toBe(true);
  await act(async()=>resolve(Response.json({visible:true,available:true})));
  await waitFor(()=>expect(result.current.available).toBe(true));
  fetchMock.mockRejectedValueOnce(Error("offline"));
  await act(async()=>result.current.refresh());
  await waitFor(()=>expect(result.current.connectionError).toBe(true));
  expect(result.current.visible).toBe(true);
  expect(result.current.available).toBe(false);
  expect(stop).toHaveBeenCalledOnce();
  fetchMock.mockResolvedValueOnce(Response.json({visible:true,available:true}));
  await act(async()=>result.current.refresh());
  await waitFor(()=>expect(result.current.available).toBe(true));
  expect(result.current.connectionError).toBeUndefined();
  unmount();
});

it("keeps YouTube discoverable on the first transient failure but hides it after explicit OFF",async()=>{
  const fetcher=vi.fn().mockRejectedValueOnce(new Error("temporary")).mockResolvedValueOnce(Response.json({visible:false,available:false})).mockRejectedValueOnce(new Error("temporary"));
  vi.stubGlobal("fetch",fetcher);
  const {result,unmount}=renderHook(()=>useYoutubeAvailability(true));
  await waitFor(()=>expect(result.current.connectionError).toBe(true));
  expect(result.current.visible).toBe(true);expect(result.current.available).toBe(false);
  await act(async()=>result.current.refresh());
  await waitFor(()=>expect(result.current.visible).toBe(false));
  await act(async()=>result.current.refresh());
  await waitFor(()=>expect(result.current.connectionError).toBe(true));
  expect(result.current.visible).toBe(false);expect(result.current.available).toBe(false);unmount();
});
