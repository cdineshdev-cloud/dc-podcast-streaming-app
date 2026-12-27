import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

it("omits the nonfunctional Play latest action when published episode data is empty, even with stale metadata", async () => {
  const view = render(<PodcastListener catalog={empty} loading={false} error="" />);
  fireEvent.click(screen.getAllByRole("button", { name: "Search" })[0]);
  fireEvent.change(screen.getByRole("textbox", { name: "Search podcasts and episodes" }), { target: { value: podcast.title } });
  const card = screen.getByRole("button", { name: "Open " + podcast.title });
  expect(card).toHaveTextContent("9 episodes");
  fireEvent.click(card);
  expect(screen.getByRole("heading", { name: podcast.title })).toBeVisible();
  expect(screen.getByText("0 playlists · 0 episodes")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Play latest" })).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "No episodes yet" })).toBeVisible();
  expect(screen.getByText("Published episodes will appear here.")).toBeVisible();
  expect(playEpisode).not.toHaveBeenCalled();
  // Independent live catalog snapshots can arrive after the podcast itself.
  view.rerender(<PodcastListener catalog={filled} loading={false} error="" />);
  const latest = screen.getByRole("button", { name: "Play latest" });
  expect(latest).toBeEnabled();
  fireEvent.click(latest);
  expect(playEpisode).toHaveBeenCalledExactlyOnceWith(episode, [episode]);
  view.rerender(<PodcastListener catalog={empty} loading={false} error="" />);
  expect(screen.queryByRole("button", { name: "Play latest" })).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "No episodes yet" })).toBeVisible();
  expect(playEpisode).toHaveBeenCalledTimes(1);
});


it("restores only explicitly selected published Pod catalog IDs from a portable link", async () => {
  window.history.replaceState(null, "", "/?view=downloads#saved=silent,missing");
  download.mockResolvedValue(true);
  render(<PodcastListener catalog={filled} loading={false} error="" />);
  const restore = await screen.findByRole("button", { name: "Restore offline downloads" });
  expect(download).not.toHaveBeenCalled();
  expect(restore).toBeEnabled();
  fireEvent.click(restore);
  await waitFor(() => expect(download).toHaveBeenCalledExactlyOnceWith(episode));
  expect(await screen.findByText("1 of 2 saved episodes available here. Missing or failed episodes can be retried online.")).toBeInTheDocument();
});


it("keeps the selected root tab and restores it with browser Back from a real playlist view",async()=>{
 const list={id:"qa",podcastId:podcast.id,title:"Synthetic learning playlist",description:"Fixture",accent:"#be1848",episodeCount:1,order:1,status:"published" as const};
 const catalog:Catalog={...filled,playlists:[list]};
 render(<PodcastListener catalog={catalog} loading={false} error=""/>);
 fireEvent.click(screen.getByRole("button",{name:"Open "+list.title}));
 expect(screen.getByRole("heading",{name:list.title})).toBeVisible();
 expect(screen.getAllByRole("button",{name:/^Home$/}).every(b=>b.getAttribute("aria-current")==="page")).toBe(true);
 window.history.back();
 await waitFor(()=>expect(screen.getByRole("heading",{name:/^Playlists$/})).toBeVisible());
 fireEvent.click(screen.getAllByRole("button",{name:/^Search$/})[0]);
 fireEvent.change(screen.getByRole("textbox",{name:"Search podcasts and episodes"}),{target:{value:list.title}});
 fireEvent.click(screen.getByRole("button",{name:"Open "+list.title}));
 expect(screen.getByRole("heading",{name:list.title})).toBeVisible();
 expect(screen.getAllByRole("button",{name:/^Search$/}).every(b=>b.getAttribute("aria-current")==="page")).toBe(true);
 window.history.back();
 await waitFor(()=>expect(screen.getByRole("textbox",{name:"Search podcasts and episodes"})).toBeVisible());
});
