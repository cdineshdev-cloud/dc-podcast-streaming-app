import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Catalog, Episode, Podcast } from "@/types/podcast";

const { playEpisode, download } = vi.hoisted(() => ({ playEpisode: vi.fn(), download: vi.fn() }));
vi.mock("@/components/player/player-provider", () => ({
  usePlayer: () => ({ current: null, queue: [], states: {}, downloads: [], downloadProgress: {}, downloadErrors: {}, volume: 1, playEpisode, download }),
  usePlayerProgress: () => ({ currentTime: 0, duration: 0 }),
}));
vi.mock("@/components/providers/pwa-provider", () => ({ OfflineBanner: () => null, InstallPodButton: () => null }));
vi.mock("@/lib/firebase/client", () => ({ isFirebaseConfigured: false }));
vi.mock("@/lib/use-catalog", () => ({ useCatalog: vi.fn() }));
vi.mock("@/lib/listener-store", () => ({ getOfflinePlaylists: async () => [], rememberOfflinePlaylist: vi.fn() }));
import { PodcastListener } from "@/components/public/podcast-app";

const podcast: Podcast = { id: "empty", categoryId: "qa", title: "QA Empty Published Podcast", description: "Synthetic", accent: "#be1848", playlistCount: 0, episodeCount: 9, order: 1, status: "published" };
const episode: Episode = { id: "silent", podcastId: podcast.id, playlistId: "qa", title: "Synthetic episode", description: "Synthetic", audioUrl: "/unused-synthetic.wav", duration: 40, episodeNumber: 1, order: 1, publishedAt: "2026-01-01", status: "published" };
const empty: Catalog = { categories: [], podcasts: [podcast], playlists: [], episodes: [] };
const filled: Catalog = { ...empty, episodes: [episode] };
afterEach(() => { cleanup(); playEpisode.mockReset(); download.mockReset(); window.history.replaceState(null, "", "/"); });


const list = {id:"qa",podcastId:podcast.id,title:"Shared learning playlist",description:"Fixture",accent:"#be1848",episodeCount:2,order:1,status:"published" as const};
const other = {...episode,id:"other",title:"Another episode",order:0};
const populated: Catalog = {...filled, playlists:[list],episodes:[episode,other]};
it("fresh link resolves asynchronous catalog snapshots to the exact playlist and highlighted episode without autoplay/download", async () => {
  window.history.replaceState(null, "", "/#episode=silent");
  const result = render(<PodcastListener catalog={{...empty, playlists:[list]}} loading={false} error="" />);
  expect(await screen.findByRole("heading",{name:"Shared episode"})).toBeVisible();
  expect(playEpisode).not.toHaveBeenCalled(); expect(download).not.toHaveBeenCalled();
  result.rerender(<PodcastListener catalog={populated} loading={false} error="" />);
  expect(await screen.findByRole("heading",{name:list.title})).toBeVisible();
  const target = result.container.querySelector('[data-shared-episode="silent"]')!;
  expect(target).toHaveTextContent(episode.title);
  expect(target).toHaveTextContent("Shared episode");
  expect(screen.getByRole("button",{name:"Play Another episode"})).toBeVisible();
  expect(result.container.querySelectorAll("[data-shared-episode]")).toHaveLength(1);
  expect(window.location.hash).toBe("#episode=silent");
  expect(playEpisode).not.toHaveBeenCalled(); expect(download).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Play "+episode.title}));
  expect(playEpisode).toHaveBeenCalledTimes(1);
  expect(playEpisode.mock.calls[0][0].id).toBe(episode.id);
  fireEvent.click(screen.getByRole("button",{name:"Playlists"}));
  expect(screen.getByRole("heading",{name:"Playlists"})).toBeVisible();
  expect(window.location.hash).toBe("");
});
it("unavailable and unpublished shared episodes do not fall back to another episode or start playback",async()=>{
  window.history.replaceState(null,"","/#episode=silent");
  render(<PodcastListener catalog={{...populated,episodes:[{...episode,status:"draft"},other]}} loading={false} error="" />);
  expect(await screen.findByRole("heading",{name:"Shared episode"})).toBeVisible();
  expect(screen.getByText(/not available in the current catalog/)).toBeVisible();
  expect(screen.queryByRole("button",{name:"Play "+other.title})).not.toBeInTheDocument();
  expect(playEpisode).not.toHaveBeenCalled();expect(download).not.toHaveBeenCalled();
});
it("leaving a waiting shared link prevents late catalog updates from navigating the listener",async()=>{
  window.history.replaceState(null,"","/#episode=silent");
  const result = render(<PodcastListener catalog={empty} loading={true} error="" />);
  expect(await screen.findByRole("heading",{name:"Shared episode"})).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"Playlists"}));
  result.rerender(<PodcastListener catalog={populated} loading={false} error="" />);
  expect(screen.getByRole("heading",{name:"Playlists"})).toBeVisible();
  expect(playEpisode).not.toHaveBeenCalled();
});
