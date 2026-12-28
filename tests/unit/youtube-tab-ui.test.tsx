import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { YoutubeTab, YoutubePanel } from "@/components/public/youtube-tab";
import { PODCAST_DISCOVERY_QUERY, PODCAST_TOPICS, rememberYoutubePosition, youtubeResumePosition, youtubeThumbnail, type YoutubeAvailability } from "@/lib/youtube-link";
const state = vi.hoisted(() => ({ payload: { visible: true, available: false } as YoutubeAvailability }));
vi.mock("@/components/public/youtube-availability", () => ({ useYoutubeAvailability: () => state.payload }));
vi.mock("@/components/public/theme-picker", () => ({ ThemePicker: () => null }));
vi.mock("next/image", () => ({ default: () => null }));
const synthetic = "synthetic01";
const fetchMock = vi.fn(), feedMock = vi.fn();
const openLink = () => fireEvent.click(screen.getByRole("button", { name: "Open video link" }));
let documentState: DocumentVisibilityState = "visible";
const originalVisibility = Object.getOwnPropertyDescriptor(document, "visibilityState");
const originalScroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView");
const originalRect = HTMLElement.prototype.getBoundingClientRect;
beforeEach(() => {
  state.payload = { visible: true, available: false }; vi.resetAllMocks(); feedMock.mockImplementation(() => Promise.resolve(Response.json({ results: [] })));
  vi.stubGlobal("fetch", (url: string, options: RequestInit) => {
    const payload = JSON.parse(String(options.body));
    return payload.query === PODCAST_DISCOVERY_QUERY || payload.query === "Indian self improvement podcast" ? feedMock() : fetchMock(url, options);
  });
  documentState = "visible"; Object.defineProperty(document, "visibilityState", { configurable: true, get: () => documentState });
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: () => undefined });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => ({ width: 320, height: 200, left: 0, top: 0, right: 320, bottom: 200, x: 0, y: 0, toJSON: () => ({}) }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private readonly callback: (entries: { isIntersecting: boolean; intersectionRatio: number }[]) => void) {}
    observe() { queueMicrotask(() => this.callback([{ isIntersecting: true, intersectionRatio: 1 }])); }
    disconnect() {}
  });
});
afterEach(() => {
  cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks();
  if (originalVisibility) Object.defineProperty(document, "visibilityState", originalVisibility);
  else Reflect.deleteProperty(document, "visibilityState");
  if (originalScroll) Object.defineProperty(HTMLElement.prototype, "scrollIntoView", originalScroll);
  else Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  HTMLElement.prototype.getBoundingClientRect = originalRect;
});
it("missing provider config offers only explicit link fallback, and OFF hides all controls", () => {
  const rendered = render(<YoutubeTab />);
  expect(screen.getByLabelText("Search YouTube")).toBeDisabled();
  openLink();
  fireEvent.change(screen.getByLabelText("YouTube or YouTube Music video link"), { target: { value: "https://music.youtube.com/watch?v=" + synthetic } });
  expect(screen.getByRole("link", { name: "Open on YouTube" })).toHaveAttribute("href", "https://www.youtube.com/watch?v=" + synthetic);
  expect(screen.getByRole("button", { name: /^Watch$/ })).toBeDisabled();
  expect(rendered.container.querySelector("iframe")).toBeNull(); expect(fetchMock).not.toHaveBeenCalled();
  state.payload = { visible: false, available: false }; rendered.rerender(<YoutubeTab />);
  expect(screen.queryByLabelText("Search YouTube")).toBeNull();
  expect(screen.queryByRole("link", { name: "Open on YouTube" })).toBeNull();
});
it("explicit metadata approval is required for an official no-autoplay visible iframe; OFF removes it", async () => {
  state.payload = { visible: true, available: true, contact: "privacy@example.invalid" };
  // This is a synthetic ID; JSDOM does not load resources, and mocked fetch can
  // only return metadata. No actual YouTube page/audio is requested.
  fetchMock.mockResolvedValueOnce(Response.json({ id: synthetic, title: "Synthetic fixture", approved: false }));
  const rendered = render(<YoutubeTab />);
  openLink();
  fireEvent.change(screen.getByLabelText("YouTube or YouTube Music video link"), { target: { value: synthetic } });
  expect(fetchMock).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /^Watch$/ }));
  await screen.findByText("Embedded playback is unavailable for this video.");
  expect(rendered.container.querySelector("iframe")).toBeNull();
  fetchMock.mockResolvedValueOnce(Response.json({ id: synthetic, title: "Synthetic fixture", approved: true }));
  fireEvent.click(await screen.findByRole("button", { name: "Close player" }));
  openLink();
  fireEvent.click(screen.getByRole("button", { name: /^Watch$/ }));
  await waitFor(() => expect(rendered.container.querySelector("iframe")).not.toBeNull());
  const frame = rendered.container.querySelector("iframe")!;
  expect(frame).toHaveAttribute("src", "https://www.youtube.com/embed/" + synthetic + "?autoplay=0&playsinline=1&enablejsapi=1&origin="+encodeURIComponent(window.location.origin));
  expect(frame).toHaveAttribute("referrerpolicy", "strict-origin-when-cross-origin");
  state.payload = { visible: false, available: false }; rendered.rerender(<YoutubeTab />);
  expect(rendered.container.querySelector("iframe")).toBeNull();
});

it("reports an empty search and gives each result its own accessible Watch action", async () => {
  state.payload = { visible: true, available: true };
  fetchMock.mockResolvedValueOnce(Response.json({ results: [] }));
  render(<YoutubeTab />);
  const query = screen.getByLabelText("Search YouTube");
  fireEvent.change(query, { target: { value: "no matching fixture" } });
  fireEvent.submit(query.closest("form")!);
  await screen.findByText("No videos with English or Tamil audio metadata were found. Try another topic.");
  fetchMock.mockResolvedValueOnce(Response.json({ results: [
    { id: "synthetic01", title: "Shared title", channel: "Fixture" },
    { id: "synthetic02", title: "Shared title", channel: "Fixture" },
  ] }));
  fireEvent.change(query, { target: { value: "same-title fixture" } });
  fireEvent.submit(query.closest("form")!);
  expect(await screen.findByRole("button", { name: "Watch Shared title (result 1)" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Watch Shared title (result 2)" })).toBeEnabled();
});
it("reports an explicit request timeout without mounting an iframe or auto-retrying", async () => {
  vi.useFakeTimers();
  state.payload = { visible: true, available: true };
  fetchMock.mockImplementationOnce((_url, options: RequestInit) => new Promise((_resolve, reject) => {
    options.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
  }));
  const rendered = render(<YoutubeTab />);
  openLink();
  fireEvent.change(screen.getByLabelText("YouTube or YouTube Music video link"), { target: { value: synthetic } });
  fireEvent.click(screen.getByRole("button", { name: /^Watch$/ }));
  await act(async () => { await vi.advanceTimersByTimeAsync(12_000); });
  expect(screen.getByText("YouTube request timed out. Try again or open a video on YouTube.")).toBeVisible();
  expect(rendered.container.querySelector("iframe")).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});


it("loads recommendations and offers actual matching video suggestions instead of invented suffixes", async () => {
  state.payload = { visible: true, available: true };
  feedMock.mockResolvedValue(Response.json({ results: [{ id: synthetic, title: "Podcast fixture", channel: "Fixture", thumbnail: "https://i.ytimg.com/vi/" + synthetic + "/mqdefault.jpg" }] }));
  render(<YoutubeTab />);
  expect(screen.queryByLabelText("YouTube or YouTube Music video link")).toBeNull();
  expect(await screen.findByRole("button", { name: "Watch Podcast fixture (result 1)" })).toBeEnabled();
  expect(feedMock).toHaveBeenCalledTimes(1);
  vi.useFakeTimers();
  const query=screen.getByLabelText("Search YouTube");
  fetchMock.mockResolvedValueOnce(Response.json({results:[{id:"synthetic02",title:"Financial planning habits",channel:"Fixture source"}]}));
  fireEvent.focus(query);fireEvent.change(query,{target:{value:"finance"}});
  expect(screen.queryByRole("button",{name:"finance podcast"})).toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
  await act(async()=>{await vi.advanceTimersByTimeAsync(1000);});
  expect(screen.getByRole("button",{name:"Watch suggestion Financial planning habits"})).toBeVisible();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toEqual({action:"search",query:"finance"});
  fireEvent.click(screen.getByRole("button",{name:"Search “finance”"}));
  expect(screen.getByRole("button",{name:"Watch Financial planning habits (result 1)"})).toBeVisible();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  openLink();
  expect(screen.getByRole("dialog")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:/^Cancel$/}));
  expect(screen.queryByRole("dialog")).toBeNull();
});
it("accepts only exact official thumbnails for the matching video", () => {
  expect(youtubeThumbnail("https://i.ytimg.com/vi/" + synthetic + "/mqdefault.jpg", synthetic)).toBeTruthy();
  for (const value of ["https://example.com/vi/" + synthetic + "/mqdefault.jpg", "https://i.ytimg.com/vi/synthetic02/mqdefault.jpg", "https://i.ytimg.com/vi/" + synthetic + "/mqdefault.jpg?x=1", "http://i.ytimg.com/vi/" + synthetic + "/mqdefault.jpg"]) expect(youtubeThumbnail(value, synthetic)).toBeUndefined();
});


it("curates dynamic learning interests and stores bounded tab-only positions by video ID", () => {
  expect(PODCAST_DISCOVERY_QUERY.length).toBeLessThanOrEqual(100);
  expect(PODCAST_TOPICS.map(item => item.label)).toEqual(expect.arrayContaining(["Interviews", "Mindset", "Habits", "Study skills", "Lifestyle", "Tamil podcasts", "English podcasts"]));
  expect(PODCAST_TOPICS.map(item=>item.label)).not.toContain("Hindi podcasts");
  rememberYoutubePosition("resumeId001", 37);
  rememberYoutubePosition("resumeId002", 12);
  expect(youtubeResumePosition("resumeId001")).toBe(37);
  expect(youtubeResumePosition("resumeId002")).toBe(12);
  expect(youtubeResumePosition("resumeId003")).toBe(0);
  rememberYoutubePosition("resumeId001", Number.NaN);
  expect(youtubeResumePosition("resumeId001")).toBe(37);
});


it("shows loading rather than disabled and reuses a supplied available status",()=>{
  const retry=vi.fn();
  const view=render(<YoutubePanel availability={{visible:false,available:false,checking:true}}/>);
  expect(screen.getByText("Connecting to YouTube…")).toBeVisible();
  expect(screen.queryByText("Admin has turned off YouTube.")).toBeNull();
  view.rerender(<YoutubePanel availability={{visible:false,available:false,checking:false,connectionError:true,refresh:retry}}/>);
  fireEvent.click(screen.getByRole("button",{name:"Retry"}));
  expect(retry).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/Something went wrong/)).toBeVisible();
  view.rerender(<YoutubePanel availability={{visible:false,available:false,checking:false}}/>);
  expect(screen.getByText("Admin has turned off YouTube.")).toBeVisible();
  expect(screen.queryByRole("button",{name:"Retry"})).toBeNull();
  view.rerender(<YoutubePanel availability={{visible:true,available:false,checking:false,refresh:retry}}/>);
  expect(screen.getByText(/Something went wrong/)).toBeVisible();
  expect(screen.getByRole("button",{name:"Retry"})).toBeEnabled();
  view.rerender(<YoutubePanel availability={{visible:true,available:true,checking:false,refresh:retry}}/>);
  expect(screen.getByLabelText("Search YouTube")).toBeEnabled();
});

it("reveals the next 12 cards without another provider request",async()=>{
  state.payload={visible:true,available:true};
  const items=Array.from({length:24},(_,i)=>({id:"more"+String(i+1).padStart(7,"0"),title:"More fixture "+(i+1),channel:"Fixture"}));
  feedMock.mockResolvedValue(Response.json({results:items}));
  render(<YoutubeTab/>);
  expect(await screen.findByRole("button",{name:"Watch More fixture 12 (result 12)"})).toBeVisible();
  expect(screen.queryByRole("button",{name:"Watch More fixture 13 (result 13)"})).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Show more"}));
  expect(screen.getByRole("button",{name:"Watch More fixture 24 (result 24)"})).toBeVisible();
  expect(screen.queryByRole("button",{name:"Show more"})).toBeNull();
  expect(feedMock).toHaveBeenCalledTimes(1);
  expect(fetchMock).not.toHaveBeenCalled();
});

it("strict topics and Shorts use original search actions and explain empty language-metadata results",async()=>{
  state.payload = {visible:true,available:true};
  fetchMock.mockImplementation(async()=>Response.json({results:[]}));
  render(<YoutubeTab/>);
  expect(screen.queryByRole("button",{name:"Hindi podcasts"})).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Tamil podcasts"}));
  await screen.findByText("No videos with English or Tamil audio metadata were found. Try another topic.");
  expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toEqual({action:"search",query:"Tamil mindset tech career finance podcast"});
  fireEvent.click(screen.getByRole("button",{name:/^Shorts$/}));
  await screen.findByText("No videos with English or Tamil audio metadata were found. Try another topic.");
  expect(JSON.parse(String(fetchMock.mock.calls[1][1].body))).toEqual({action:"shorts",query:"Tamil English tech career communication mindset habits shorts"});
});
it("normal typed search sends the official search action and empty results explain language metadata",async()=>{
  state.payload={visible:true,available:true};
  fetchMock.mockResolvedValueOnce(Response.json({results:[]}));
  render(<YoutubeTab/>);
  const query=screen.getByLabelText("Search YouTube");
  fireEvent.change(query,{target:{value:"Indian habits"}});
  fireEvent.submit(query.closest("form")!);
  await screen.findByText("No videos with English or Tamil audio metadata were found. Try another topic.");
  expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toEqual({action:"search",query:"Indian habits"});
});

it("Hindi discovery suggestions remain strict, explicit submit permits Hindi and previous Hindi results cannot leak into suggestions",async()=>{
  state.payload={visible:true,available:true};
  render(<YoutubeTab/>);
  vi.useFakeTimers();
  const query=screen.getByLabelText("Search YouTube");
  fetchMock.mockResolvedValueOnce(Response.json({results:[{id:"synthetic01",title:"Strict English habits",channel:"Fixture"}]}));
  fireEvent.focus(query);fireEvent.change(query,{target:{value:"Hindi habits"}});
  await act(async()=>{await vi.advanceTimersByTimeAsync(1000)});
  expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toEqual({action:"search",query:"Hindi habits"});
  fetchMock.mockResolvedValueOnce(Response.json({results:[{id:"synthetic02",title:"हिंदी habits",channel:"Fixture"}]}));
  await act(async()=>{fireEvent.submit(query.closest("form")!)});
  expect(JSON.parse(String(fetchMock.mock.calls[1][1].body))).toEqual({action:"searchHindi",query:"Hindi habits"});
  expect(screen.getByRole("button",{name:"Watch हिंदी habits (result 1)"})).toBeVisible();
  fetchMock.mockResolvedValueOnce(Response.json({results:[]}));
  fireEvent.focus(query);fireEvent.change(query,{target:{value:"habits"}});
  await act(async()=>{await vi.advanceTimersByTimeAsync(1000)});
  expect(screen.queryByRole("button",{name:"Watch suggestion हिंदी habits"})).toBeNull();
  expect(JSON.parse(String(fetchMock.mock.calls[2][1].body))).toEqual({action:"search",query:"habits"});
});
it("reopening discovery rerolls even identical incoming verified pool, with no persistent recommendation history",async()=>{
  state.payload={visible:true,available:true};
  const incoming=[{id:"freshfeed01",title:"Fresh fixture A",channel:"A"},{id:"freshfeed02",title:"Fresh fixture B",channel:"B"}];
  feedMock.mockImplementation(()=>Promise.resolve(Response.json({results:incoming})));
  const view=render(<YoutubePanel showDiscovery={false}/>);
  expect(feedMock).not.toHaveBeenCalled();
  view.rerender(<YoutubePanel showDiscovery/>);
  expect(await screen.findByRole("button",{name:"Watch Fresh fixture A (result 1)"})).toBeVisible();
  view.rerender(<YoutubePanel showDiscovery={false}/>);
  view.rerender(<YoutubePanel showDiscovery/>);
  expect(await screen.findByRole("button",{name:"Watch Fresh fixture B (result 1)"})).toBeVisible();
  expect(feedMock).toHaveBeenCalledTimes(2);
});
