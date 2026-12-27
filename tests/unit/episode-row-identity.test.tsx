import { createElement } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { EpisodeRow } from "@/components/public/episode-row";
import type { Episode } from "@/types/podcast";

const { usePlayerMock } = vi.hoisted(() => ({ usePlayerMock: vi.fn() }));
vi.mock("@/components/player/player-provider", () => ({ usePlayer: usePlayerMock }));
afterEach(() => { cleanup(); usePlayerMock.mockReset(); });

const latest: Episode = {
  id: "revision", podcastId: "pod", playlistId: "p", title: "Revised lesson",
  description: "New recording", audioUrl: "/api/audio/revision?v=new", duration: 55,
  episodeNumber: 1, order: 1, publishedAt: "2026-01-01", status: "published",
};
const old: Episode = { ...latest, audioUrl: "/api/audio/revision?v=old", duration: 40 };
const other: Episode = { ...latest, id: "other", title: "தமிழ் Other lesson", audioUrl: "/api/audio/other?v=1", duration: 30 };

function player(current: Episode) {
  return {
    current, playing: true, loading: false, states: {}, downloadProgress: {}, downloadErrors: {},
    downloads: [{ episodeId: old.id, audioUrl: old.audioUrl, title: old.title }],
    playEpisode: vi.fn(), react: vi.fn(), download: vi.fn(), cancelDownload: vi.fn(), removeDownload: vi.fn(),
  };
}

it("marks only the exact playing media revision as current, and labels switching accordingly", () => {
  const state = player(old);
  usePlayerMock.mockReturnValue(state);
  const view = render(createElement(EpisodeRow, { episode: latest, queue: [latest, other] }));
  expect(screen.getByRole("article")).not.toHaveClass("is-current");
  fireEvent.click(screen.getByRole("button", { name: "Play Revised lesson" }));
  expect(state.playEpisode).toHaveBeenCalledWith(latest, [latest, other]);
  usePlayerMock.mockReturnValue({ ...state, current: latest });
  view.rerender(createElement(EpisodeRow, { episode: latest, queue: [latest, other] }));
  expect(screen.getByRole("article")).toHaveClass("is-current");
  expect(screen.getByRole("button", { name: "Pause Revised lesson" })).toBeVisible();

  view.rerender(createElement(EpisodeRow, { episode: old, queue: [old] }));
  expect(screen.getByRole("article")).not.toHaveClass("is-current");
  expect(screen.getByRole("button", { name: "Play Revised lesson" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Remove offline download: Revised lesson" }));
  expect(state.removeDownload).toHaveBeenCalledWith(old);
});

it("identifies each row action and progress with the actual episode title", () => {
  const state = { ...player(old), states: { [latest.id]: { progress: 20, reaction: "like" } }, downloadProgress: { [other.id]: 42 } };
  usePlayerMock.mockReturnValue(state);
  render(createElement("div", null,
    createElement(EpisodeRow, { episode: latest, queue: [latest, other] }),
    createElement(EpisodeRow, { episode: other, queue: [latest, other] }),
  ));
  expect(screen.getByRole("button", { name: "Like episode: Revised lesson" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByRole("button", { name: "Like episode: தமிழ் Other lesson" }));
  expect(state.react).toHaveBeenCalledWith(other.id, "like");
  fireEvent.click(screen.getByRole("button", { name: "Dislike episode: Revised lesson" }));
  expect(state.react).toHaveBeenCalledWith(latest.id, "dislike");
  fireEvent.click(screen.getByRole("button", { name: "Download inside app: Revised lesson" }));
  expect(state.download).toHaveBeenCalledWith(latest);
  fireEvent.click(screen.getByRole("button", { name: "Cancel offline download: தமிழ் Other lesson" }));
  expect(state.cancelDownload).toHaveBeenCalledWith(other.id);
  expect(screen.getByRole("progressbar", { name: "Listening progress: Revised lesson" })).toHaveAttribute("aria-valuenow", "36");
  expect(screen.getByRole("progressbar", { name: "Download progress: தமிழ் Other lesson" })).toHaveAttribute("aria-valuenow", "42");
});

it("shows embedded download controls while matching exact recording identity", () => {
  const state = { ...player(old), downloadProgress: { [latest.id]: 42 }, downloadErrors: { [latest.id]: "Stale download error" } };
  usePlayerMock.mockReturnValue(state);
  const view = render(createElement(EpisodeRow, { episode: latest, queue: [latest, other], embedded: true }));
  expect(screen.getByRole("button", { name: "Play Revised lesson" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Cancel offline download: Revised lesson" })).toBeEnabled();
  expect(screen.getByRole("progressbar", { name: "Download progress: Revised lesson" })).toHaveAttribute("aria-valuenow", "42");
  expect(screen.getByText("Stale download error")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Like episode: Revised lesson" }));
  expect(state.react).toHaveBeenCalledWith(latest.id, "like");
  view.rerender(createElement(EpisodeRow, { episode: old, queue: [old], embedded: true }));
  expect(screen.getByRole("button", { name: "Pause Revised lesson" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Remove offline download: Revised lesson" })).toBeVisible();
  expect(screen.getByText("Offline ready")).toBeVisible();
});



it("routes YouTube catalog video only to the visible official player, not audio or downloads",()=>{
  const state=usePlayerMock();
  // Include the normal fixture player fields so the row renders without any provider traffic.
  const player={...state,current:null,states:{},downloads:[],downloadProgress:{},downloadErrors:{},playEpisode:vi.fn(),react:vi.fn(),download:vi.fn()};
  usePlayerMock.mockReturnValue(player);
  const video={...latest,audioUrl:"",youtubeVideoId:"synthetic01"};
  const onYoutube=vi.fn();
  render(createElement(EpisodeRow,{episode:video,queue:[video],onYoutube,youtubeAvailable:true}));
  fireEvent.click(screen.getByRole("button",{name:"Play Revised lesson"}));
  expect(onYoutube).toHaveBeenCalledWith(video);
  expect(player.playEpisode).not.toHaveBeenCalled();
  expect(screen.queryByRole("button",{name:/Download inside app/})).toBeNull();
});
