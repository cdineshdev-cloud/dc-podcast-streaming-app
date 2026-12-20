"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Download, Headphones, Home, Library, Moon, Search, Settings, Sun } from "lucide-react";
import { CatalogCard } from "@/components/public/catalog-card";
import { CoverArt } from "@/components/public/cover-art";
import { EpisodeRow } from "@/components/public/episode-row";
import { MiniPlayer } from "@/components/player/mini-player";
import { NowPlaying } from "@/components/player/now-playing";
import { usePlayer } from "@/components/player/player-provider";
import { useTheme } from "@/components/providers/theme-provider";
import { useCatalog } from "@/lib/use-catalog";
import type { Episode, PublicView } from "@/types/podcast";

const navItems = [
  { type: "home" as const, label: "Home", icon: Home },
  { type: "search" as const, label: "Search", icon: Search },
  { type: "library" as const, label: "Library", icon: Library },
  { type: "downloads" as const, label: "Downloads", icon: Download },
];

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return <section className="content-section"><div className="section-heading"><div><h2>{title}</h2>{description ? <p>{description}</p> : null}</div></div>{children}</section>;
}

function EmptyState({ title, text }: { title: string; text: string }) {
  return <div className="empty-state"><Headphones /><h3>{title}</h3><p>{text}</p></div>;
}

export function PodcastApp() {
  const { catalog, source, loading } = useCatalog();
  const player = usePlayer();
  const { theme, toggle } = useTheme();
  const [view, setView] = useState<PublicView>({ type: "home" });
  const [searchText, setSearchText] = useState("");

  const continueListening = useMemo(() => catalog.episodes.filter((episode) => {
    const state = player.states[episode.id];
    return state && state.progress > 0 && !state.completed;
  }).sort((a, b) => (player.states[b.id]?.lastPlayedAt ?? "").localeCompare(player.states[a.id]?.lastPlayedAt ?? "")), [catalog.episodes, player.states]);

  const recentEpisodes = useMemo(() => [...catalog.episodes].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, 6), [catalog.episodes]);
  const likedEpisodes = useMemo(() => catalog.episodes.filter((episode) => player.states[episode.id]?.reaction === "like"), [catalog.episodes, player.states]);
  const downloadedEpisodes = useMemo(() => {
    const byId = new Map(catalog.episodes.map((episode) => [episode.id, episode]));
    return player.downloads.map((download) => {
      const episode = byId.get(download.episodeId);
      return episode ? { ...episode, audioUrl: download.audioUrl } : {
        id: download.episodeId, podcastId: "", playlistId: "", title: download.title,
        description: "Downloaded for offline listening.", audioUrl: download.audioUrl,
        duration: 0, episodeNumber: 0, order: 0, publishedAt: download.downloadedAt,
        status: "published" as const,
      };
    });
  }, [catalog.episodes, player.downloads]);
  const recentlyPlayed = useMemo(() => catalog.episodes.filter((episode) => player.states[episode.id]?.lastPlayedAt).sort((a, b) => (player.states[b.id]?.lastPlayedAt ?? "").localeCompare(player.states[a.id]?.lastPlayedAt ?? "")).slice(0, 8), [catalog.episodes, player.states]);

  const openEpisodeSearch = useMemo(() => {
    const term = searchText.trim().toLowerCase();
    if (!term) return [];
    return catalog.episodes.filter((episode) => `${episode.title} ${episode.description}`.toLowerCase().includes(term));
  }, [catalog.episodes, searchText]);
  const podcastSearch = useMemo(() => {
    const term = searchText.trim().toLowerCase();
    if (!term) return [];
    return catalog.podcasts.filter((podcast) => `${podcast.title} ${podcast.description}`.toLowerCase().includes(term));
  }, [catalog.podcasts, searchText]);
  const playlistSearch = useMemo(() => {
    const term = searchText.trim().toLowerCase();
    if (!term) return [];
    return catalog.playlists.filter((playlist) => `${playlist.title} ${playlist.description}`.toLowerCase().includes(term));
  }, [catalog.playlists, searchText]);

  function episodeList(items: Episode[], emptyTitle = "Nothing here yet", emptyText = "New episodes will appear here.") {
    return items.length ? <div className="episode-list">{items.map((episode) => <EpisodeRow key={episode.id} episode={episode} queue={items} />)}</div> : <EmptyState title={emptyTitle} text={emptyText} />;
  }

  function renderHome() {
    return <>
      <section className="hero-panel"><div><span className="eyebrow">Listen. Learn. Build.</span><h1>Ideas that stay with you.</h1><p>Cybersecurity, finance and thinking podcasts in clear Tamil + English. No listener login.</p><button onClick={() => recentEpisodes[0] && void player.playEpisode(recentEpisodes[0], recentEpisodes)}><Headphones /> Start listening</button></div><div className="hero-orbit" aria-hidden="true"><span /><span /><span /></div></section>
      {continueListening.length ? <Section title="Continue Listening" description="Pick up exactly where you stopped.">{episodeList(continueListening)}</Section> : null}
      <Section title="Podcast Categories" description="Choose a path, then explore its playlists."><div className="category-strip">{catalog.categories.map((category) => <button key={category.id} onClick={() => { const podcast = catalog.podcasts.find((item) => item.categoryId === category.id); if (podcast) setView({ type: "podcast", podcastId: podcast.id }); }}><strong>{category.name}</strong><span>{category.description}</span></button>)}</div></Section>
      <Section title="Featured Podcasts"><div className="card-grid">{catalog.podcasts.map((podcast) => <CatalogCard key={podcast.id} {...podcast} meta={`${podcast.playlistCount} playlists · ${podcast.episodeCount} episodes`} onOpen={() => setView({ type: "podcast", podcastId: podcast.id })} />)}</div></Section>
      <Section title="Recently Added">{episodeList(recentEpisodes)}</Section>
      {recentlyPlayed.length ? <Section title="Recently Played">{episodeList(recentlyPlayed)}</Section> : null}
    </>;
  }

  function renderSearch() {
    const hasQuery = Boolean(searchText.trim());
    return <><div className="page-title"><span className="eyebrow">Find your next lesson</span><h1>Search</h1></div><label className="search-box"><Search /><span className="sr-only">Search podcasts and episodes</span><input autoFocus value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="Search Tamil or English titles…" /></label>{hasQuery ? <div className="search-results">{podcastSearch.length ? <Section title="Podcasts"><div className="card-grid compact">{podcastSearch.map((podcast) => <CatalogCard key={podcast.id} {...podcast} meta={`${podcast.episodeCount} episodes`} onOpen={() => setView({ type: "podcast", podcastId: podcast.id })} />)}</div></Section> : null}{playlistSearch.length ? <Section title="Playlists"><div className="card-grid compact">{playlistSearch.map((playlist) => <CatalogCard key={playlist.id} {...playlist} meta={`${playlist.episodeCount} episodes`} onOpen={() => setView({ type: "playlist", playlistId: playlist.id })} />)}</div></Section> : null}<Section title="Episodes">{episodeList(openEpisodeSearch, "No matching episodes", "Try a shorter or different phrase.")}</Section></div> : <EmptyState title="Search everything" text="Podcast titles, playlists, episodes and descriptions are searchable." />}</>;
  }

  function renderLibrary() {
    return <><div className="page-title"><span className="eyebrow">Stored only on this device</span><h1>Your Library</h1><p>No listener account is required.</p></div>{continueListening.length ? <Section title="Continue Listening">{episodeList(continueListening)}</Section> : null}<Section title="Liked Episodes">{episodeList(likedEpisodes, "No liked episodes", "Use the thumbs-up button while listening.")}</Section><Section title="Listening History">{episodeList(recentlyPlayed, "No listening history", "Play an episode and it will appear here.")}</Section></>;
  }

  function renderDownloads() {
    return <><div className="page-title"><span className="eyebrow">In-app offline listening</span><h1>Downloads</h1><p>Audio stays inside this browser/PWA and can be removed any time.</p></div><Section title={`${downloadedEpisodes.length} downloaded episode${downloadedEpisodes.length === 1 ? "" : "s"}`}>{episodeList(downloadedEpisodes, "Nothing downloaded", "Tap the download icon on an episode to make it available offline.")}</Section></>;
  }

  function renderPodcast(podcastId: string) {
    const podcast = catalog.podcasts.find((item) => item.id === podcastId);
    if (!podcast) return <EmptyState title="Podcast unavailable" text="This podcast may be unpublished." />;
    const playlists = catalog.playlists.filter((item) => item.podcastId === podcast.id);
    const episodes = catalog.episodes.filter((item) => item.podcastId === podcast.id);
    return <><section className="collection-hero"><CoverArt {...podcast} size="hero" /><div><span className="eyebrow">Podcast</span><h1>{podcast.title}</h1><p>{podcast.description}</p><strong>{playlists.length} playlists · {episodes.length} episodes</strong><button onClick={() => episodes[0] && void player.playEpisode(episodes[0], episodes)}><Headphones /> Play latest</button></div></section><Section title="Playlists"><div className="card-grid">{playlists.map((playlist) => <CatalogCard key={playlist.id} {...playlist} meta={`${playlist.episodeCount} episodes`} onOpen={() => setView({ type: "playlist", playlistId: playlist.id })} />)}</div></Section><Section title="All Episodes">{episodeList(episodes)}</Section></>;
  }

  function renderPlaylist(playlistId: string) {
    const playlist = catalog.playlists.find((item) => item.id === playlistId);
    if (!playlist) return <EmptyState title="Playlist unavailable" text="This playlist may be unpublished." />;
    const episodes = catalog.episodes.filter((item) => item.playlistId === playlist.id).sort((a, b) => a.order - b.order);
    return <><section className="collection-hero"><CoverArt {...playlist} size="hero" /><div><span className="eyebrow">Playlist</span><h1>{playlist.title}</h1><p>{playlist.description}</p><strong>{episodes.length} episodes</strong><button onClick={() => episodes[0] && void player.playEpisode(episodes[0], episodes)}><Headphones /> Play from start</button></div></section><Section title="Episodes">{episodeList(episodes)}</Section></>;
  }

  const content = view.type === "home" ? renderHome() : view.type === "search" ? renderSearch() : view.type === "library" ? renderLibrary() : view.type === "downloads" ? renderDownloads() : view.type === "podcast" ? renderPodcast(view.podcastId) : renderPlaylist(view.playlistId);

  return (
    <div className="app-shell">
      <aside className="sidebar"><div className="brand"><span><Headphones /></span><strong>DC Podcasts</strong></div><nav aria-label="Main navigation">{navItems.map(({ type, label, icon: Icon }) => <button key={type} className={view.type === type ? "active" : ""} onClick={() => setView({ type })}><Icon />{label}</button>)}</nav><div className="sidebar-footer"><button onClick={toggle}>{theme === "dark" ? <Sun /> : <Moon />} {theme === "dark" ? "Light theme" : "Dark theme"}</button><Link href="/admin"><Settings /> Admin</Link><small>{loading ? "Syncing catalog…" : source === "firestore" ? "Live catalog" : "Demo catalog"}</small></div></aside>
      <main className="main-content"><header className="topbar"><button className="mobile-brand" onClick={() => setView({ type: "home" })}><Headphones /> DC Podcasts</button><div className="topbar-actions"><button onClick={toggle} aria-label="Toggle theme">{theme === "dark" ? <Sun /> : <Moon />}</button><span className="listener-badge">Listener mode · no login</span></div></header><div className="content-wrap">{content}</div></main>
      <nav className="mobile-nav" aria-label="Mobile navigation">{navItems.map(({ type, label, icon: Icon }) => <button key={type} className={view.type === type ? "active" : ""} onClick={() => setView({ type })}><Icon /><span>{label}</span></button>)}</nav>
      <MiniPlayer /><NowPlaying />
    </div>
  );
}
