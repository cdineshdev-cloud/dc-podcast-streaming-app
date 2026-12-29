"use client";

import "./pod-listener.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronDown, CircleCheck, Download, Headphones, Home, Library, Bookmark, LogOut, Search, PlaySquare } from "lucide-react";
import { CatalogCard } from "@/components/public/catalog-card";
import { CoverArt } from "@/components/public/cover-art";
import { EpisodeRow } from "@/components/public/episode-row";
import { MiniPlayer } from "@/components/player/mini-player";
import { NowPlaying } from "@/components/player/now-playing";
import { usePlayer } from "@/components/player/player-provider";
import { InstallPodButton, OfflineBanner } from "@/components/providers/pwa-provider";
import { useYoutubeAvailability } from "./youtube-availability";
import { YoutubePanel, type YoutubePanelController, type YoutubeSelection } from "./youtube-tab";
import { claimYoutube, releaseYoutube, subscribePodAudioIntent } from "@/lib/media-focus";
import { ThemePicker } from "@/components/public/theme-picker";
import { formatPlaylistDate } from "@/lib/format";
import { sortPlaylistItems } from "@/lib/playlist-order";
import { normalizeAvailability, playlistAvailabilityBadge, playlistAvailabilityMessage } from "@/lib/playlist-availability";
import { useCatalog } from "@/lib/use-catalog";
import { getOfflinePlaylists, rememberOfflinePlaylist } from "@/lib/listener-store";
import { availableOfflineTracks, makeOfflinePlaylist, sameOfflinePlaylist, savePlaylistTracks } from "@/lib/offline-playlist";
import { readEpisodePodLink, resolveSharedEpisode } from "@/lib/episode-pod-link";
import { makeSavedPodLink, readSavedPodLink } from "@/lib/saved-pod-link";
import type { Category, Episode, OfflinePlaylist, Playlist, Podcast, PublicView } from "@/types/podcast";
import type { YoutubeResult } from "@/lib/youtube-link";

const navItems = [
  { type: "home" as const, label: "Home", icon: Home },
  { type: "search" as const, label: "Search", icon: Search },
  { type: "library" as const, label: "Library", icon: Library },
  { type: "downloads" as const, label: "Downloads", icon: Download },
];

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return <section className="content-section"><div className="section-heading"><div><h2>{title}</h2>{description ? <p>{description}</p> : null}</div></div>{children}</section>;
}

function DeviceStorageDetails({ downloads }: { downloads: number }) {
  const [storage, setStorage] = useState<{ usage?: number; quota?: number; persistent: boolean | null }>({persistent:null});
  useEffect(() => {
    let active = true;
    void Promise.all([navigator.storage?.estimate?.().catch(() => undefined), navigator.storage?.persisted?.().catch(() => undefined)]).then(([estimate, persistent]) => {
      if(active)setStorage({usage:estimate?.usage,quota:estimate?.quota,persistent:typeof persistent === "boolean"?persistent:null});
    });
    return () => { active = false; };
  }, [downloads]);
  const size = (bytes: number) => bytes >= 1024 ** 3 ? (bytes / 1024 ** 3).toFixed(2) + " GB" : (bytes / 1024 ** 2).toFixed(1) + " MB";
  return <details className="pod-device-storage"><summary>Device storage{storage.usage!==undefined?" · "+size(storage.usage):""}</summary><p>{storage.persistent === true ? "Persistent storage granted" : storage.persistent === false ? "Browser-managed storage" : "Storage protection status unavailable"}{storage.quota!==undefined?" · estimated quota "+size(storage.quota):""}. Clearing site data or storage eviction may remove downloaded audio. Your saved Pod link restores the list, not the audio bytes.</p></details>;
}

function EmptyState({ title, text }: { title: string; text: string }) {
  return <div className="empty-state"><Headphones /><h3>{title}</h3><p>{text}</p></div>;
}

function HomeCategorySection({ group, onOpenPlaylist }: { group: { id: string; name: string; status: string; playlists: Playlist[] }; onOpenPlaylist: (playlistId: string) => void }) { return <details open className="home-category-group"><summary className="home-category-summary"><ChevronDown className="home-category-chevron" size={16} aria-hidden="true" /><span>{group.name}</span>{group.status === "draft" ? <span className="availability-badge is-draft">Unpublished</span> : null}</summary><div className="home-category-panel"><div className="catalog-grid">{group.playlists.map((playlist) => <button className="catalog-card" key={playlist.id} onClick={() => onOpenPlaylist(playlist.id)} aria-label={`Open ${playlist.title}`}><CoverArt title={playlist.title} accent={playlist.accent} src={playlist.coverUrl} decorative /><span className="catalog-card-copy"><strong>{playlist.title}</strong>{playlist.playlistDate ? <em><time dateTime={playlist.playlistDate}>{formatPlaylistDate(playlist.playlistDate)}</time></em> : null}<span className="catalog-card-badges"><span className={`availability-badge is-${normalizeAvailability(playlist.availability)}`}>{playlistAvailabilityBadge(playlist.availability)}</span>{playlist.status !== "published" ? <span className="availability-badge is-draft">Unpublished</span> : null}</span></span></button>)}</div></div></details>; } export function PodcastApp({ embedded = false, initialView = "home" }: { embedded?: boolean; initialView?: "home" | "youtube" } = {}) {
  return <PodcastListener {...useCatalog()} embedded={embedded} initialView={initialView} />;
}

export function PodcastListener({ catalog, loading, error, embedded = false, initialView = "home" }: ReturnType<typeof useCatalog> & { embedded?: boolean; initialView?: "home" | "youtube" }) {
  const player = usePlayer();
  const updateAvailability = player.updateAvailability;
  const canDownload = player.canDownload;
  // updateAvailability synced below activeCatalog
  type View = PublicView | { type: "youtube" } | { type: "savedYoutube" } | { type: "sharedEpisode"; episodeId: string };
  const [view, setViewState] = useState<View>({ type: initialView });
  type RootView = "home"|"search"|"library"|"downloads"|"youtube";
  type Layer = "audio"|"video";
  const [rootView,setRootView]=useState<RootView>(initialView);
  const viewRef=useRef<View>({type:initialView}),rootRef=useRef<RootView>(initialView);
  const audioOpenRef=useRef(false),videoOpenRef=useRef(false);
  const closeAudioRef=useRef<()=>void>(()=>{});
  const closingLayer=useRef<Layer|null>(null),queuedView=useRef<View|null>(null),queuedLayer=useRef<Layer|null>(null);
  const isRoot=useCallback((next:View): next is {type:RootView}=>["home","search","library","downloads","youtube"].includes(next.type),[]);
  const [activeVideo, setActiveVideo] = useState<YoutubeSelection | null>(null);
  const [catalogVideo, setCatalogVideo] = useState<string | null>(null);
  const [videoDocked,setVideoDocked]=useState(false);
  const videoController = useRef<YoutubePanelController>(null);
  const clearVideo = useCallback(() => {releaseYoutube();setActiveVideo(null);setCatalogVideo(null);setVideoDocked(false);}, []);
  const youtube = useYoutubeAvailability(true, 0, clearVideo);
  const [savedMeta, setSavedMeta] = useState<{ visible: boolean; items: YoutubeResult[]; isAdmin: boolean }>({ visible: false, items: [], isAdmin: false });
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const response = await fetch("/api/youtube/saved", { cache: "no-store" });
        if (!response.ok) return;
        const data = await response.json();
        if (alive) setSavedMeta({ visible: Boolean(data.visible), items: Array.isArray(data.items) ? data.items : [], isAdmin: Boolean(data.isAdmin) });
      } catch {
        // Ignore saved YouTube metadata fetch errors.
      }
    })();
    return () => { alive = false; };
  }, []);
  const [adminCatalog, setAdminCatalog] = useState<{ categories: Category[]; podcasts: Podcast[]; playlists: Playlist[]; episodes: Episode[] } | null>(null);
  useEffect(() => {
    if (!savedMeta.isAdmin) return;
    let active = true;
    void (async () => {
      try {
        const res = await fetch("/api/admin/content", { cache: "no-store" });
        if (!res.ok) return;
        const d = (await res.json()) as { category?: Category[]; podcast?: Podcast[]; playlist?: Playlist[]; episode?: Episode[] };
        if (active) setAdminCatalog({ categories: d.category ?? [], podcasts: d.podcast ?? [], playlists: d.playlist ?? [], episodes: d.episode ?? [] });
      } catch {
        // Ignore admin catalog preview fetch errors.
      }
    })();
    return () => { active = false; };
  }, [savedMeta.isAdmin]);
  const activeCatalog = savedMeta.isAdmin && adminCatalog ? adminCatalog : catalog;
  useEffect(() => { updateAvailability?.(activeCatalog.playlists, activeCatalog.episodes); }, [updateAvailability, activeCatalog.playlists, activeCatalog.episodes]);
  async function adminLogout() { try { await fetch("/api/auth/session", { method: "DELETE", cache: "no-store" }); } finally { setAdminCatalog(null); setSavedMeta(prev => ({ ...prev, isAdmin: false })); } }
  useEffect(() => {
    if (catalogVideo && youtube.available) {
      const selected = activeCatalog.episodes.find(episode=>episode.youtubeVideoId===catalogVideo);
      const playlist = activeCatalog.playlists.find(item=>item.id===selected?.playlistId);
      const queue = selected ? sortPlaylistItems(activeCatalog.episodes.filter(item=>item.playlistId===selected.playlistId && !!item.youtubeVideoId)).map(item=>({id:item.youtubeVideoId!,title:item.title,channel:playlist?.title ?? "Pod"})) : [];
      videoController.current?.open(catalogVideo,true,queue);
    }
  }, [catalogVideo, youtube.available, activeCatalog.episodes, activeCatalog.playlists]);
  const handleVideoSelected = useCallback((video: YoutubeSelection) => {setActiveVideo(video);setCatalogVideo(null);}, []);
  const playCatalogVideo = (episode: Episode) => {
    if (episode.youtubeVideoId && youtube.available) setCatalogVideo(episode.youtubeVideoId);
  };
  useEffect(() => subscribePodAudioIntent(clearVideo), [clearVideo]);
  const setView = useCallback((next: View) => {
    if(closingLayer.current){queuedView.current=next;return;}
    if(JSON.stringify(viewRef.current)===JSON.stringify(next))return;
    viewRef.current=next;setViewState(next);
    if(isRoot(next)){rootRef.current=next.type;setRootView(next.type);}
    if(!embedded){
      const path=next.type==="youtube"?"/youtube":next.type==="sharedEpisode"?"/#episode="+next.episodeId:"/";
      const href=next.type==="downloads"&&window.location.pathname==="/"&&new URLSearchParams(window.location.search).get("view")==="downloads"?window.location.href:path;
      window.history.pushState({...window.history.state,podView:next,podRoot:rootRef.current,podLayer:null,podDepth:Number(window.history.state?.podDepth||0)+1},"",href);
    }
  }, [embedded,isRoot]);
  const syncLayer=useCallback((layer:Layer,open:boolean)=>{
    if(embedded)return;
    const prior=window.history.state;
    if(open&&closingLayer.current){queuedLayer.current=layer;return;}
    if(open&&prior?.podLayer!==layer)window.history.pushState({...prior,podView:viewRef.current,podRoot:rootRef.current,podLayer:layer},"",window.location.href);
    else if(!open&&prior?.podLayer===layer&&!closingLayer.current){closingLayer.current=layer;window.history.back();}
  },[embedded]);
  const onVideoPresentation=useCallback((open:boolean)=>{
    if(videoOpenRef.current===open)return;
    videoOpenRef.current=open;syncLayer("video",open);
  },[syncLayer]);
  const expanded=Boolean(player.expanded&&player.current);
  const toggleAudioExpanded=player.toggleExpanded;
  useEffect(()=>{
    closeAudioRef.current=()=>{if(audioOpenRef.current)toggleAudioExpanded();};
    if(audioOpenRef.current!==expanded){audioOpenRef.current=expanded;syncLayer("audio",expanded);}
  },[expanded,toggleAudioExpanded,syncLayer]);
  useEffect(() => {
    if (embedded) return;
    window.history.replaceState({...window.history.state,podView:viewRef.current,podRoot:rootRef.current,podLayer:null,podDepth:0},"",window.location.href);
    const change = (event:PopStateEvent) => {
      const state=event.state;
      const wasClosing=closingLayer.current;closingLayer.current=null;
      const next:View=state?.podView&&["home","search","library","downloads","youtube","playlist","podcast","offlinePlaylist","sharedEpisode"].includes(state.podView.type)?state.podView:{type:window.location.pathname==="/youtube"?"youtube":"home"};
      if(videoOpenRef.current&&state?.podLayer!=="video"&&(!wasClosing||wasClosing==="video")){videoOpenRef.current=false;videoController.current?.back();}
      if(audioOpenRef.current&&state?.podLayer!=="audio"&&(!wasClosing||wasClosing==="audio"))closeAudioRef.current();
      viewRef.current=next;setViewState(next);
      const root:RootView=["home","search","library","downloads","youtube"].includes(state?.podRoot)?state.podRoot:isRoot(next)?next.type:"home";
      rootRef.current=root;setRootView(root);
      const deferredView=queuedView.current;queuedView.current=null;
      const deferredLayer=queuedLayer.current;queuedLayer.current=null;
      if(deferredView)setView(deferredView);
      if(deferredLayer&&((deferredLayer==="video"&&videoOpenRef.current)||(deferredLayer==="audio"&&audioOpenRef.current)))syncLayer(deferredLayer,true);
    };
    window.addEventListener("popstate", change);
    return () => window.removeEventListener("popstate", change);
  }, [embedded,isRoot,setView,syncLayer]);
  const openYoutube = () => setView({ type: "youtube" });
  const backFromDetail=()=>{if(!embedded&&window.history.state?.podDepth>0&&window.history.state?.podView?.type===view.type)window.history.back();else setView({type:rootView});};
  const pauseForVideo = () => {
    claimYoutube();
    // setPlayback(false) pauses immediately and cancels pending audio play.
    void player.setPlayback(false);
    if (player.expanded) player.toggleExpanded();
  };
  const [searchText, setSearchText] = useState("");
  const [restoreIds, setRestoreIds] = useState<string[]>([]);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [restoreNotice, setRestoreNotice] = useState("");
  const restoreTask = useRef<{ canceled: boolean; episodeId?: string } | null>(null);
  useEffect(() => {
    const shortcut = new URLSearchParams(window.location.search).get("view");
    if (embedded && !navigator.onLine) {
      const frame = requestAnimationFrame(() => setView({ type: "downloads" }));
      return () => cancelAnimationFrame(frame);
    }
    if (!embedded && initialView === "home" && window.location.pathname === "/") {
      const id = readEpisodePodLink(window.location.hash);
      if (id) {
        const frame = requestAnimationFrame(() => {
          if (viewRef.current.type !== initialView) return;
          const next: View = { type: "sharedEpisode", episodeId: id };
          viewRef.current = next;
          setViewState(next);
          window.history.replaceState({...window.history.state,podView:next,podRoot:"home",podLayer:null,podDepth:0},"",window.location.href);
        });
        return () => cancelAnimationFrame(frame);
      }
    }
    if (embedded || (shortcut !== "search" && shortcut !== "downloads" && shortcut !== "library")) return;
    const frame = requestAnimationFrame(() => {
      setView({ type: shortcut });
      if (shortcut === "downloads") setRestoreIds(readSavedPodLink(window.location.hash));
    });
    return () => cancelAnimationFrame(frame);
  }, [embedded, initialView, setView]);

  const [offlinePlaylists, setOfflinePlaylists] = useState<OfflinePlaylist[]>([]);
  const [batch, setBatch] = useState<{ id: string; done: number; total: number } | null>(null);
  const batchTask = useRef<{ canceled: boolean; episodeId?: string } | null>(null);
  const [batchNotice, setBatchNotice] = useState<{ id: string; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getOfflinePlaylists().then((items) => {
      if (!cancelled) setOfflinePlaylists((current) => [...current, ...items.filter((item) => !current.some((saved) => saved.id === item.id))]);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  const savedLink = useMemo(() => makeSavedPodLink(player.downloads.map(item => item.episodeId)), [player.downloads]);
  const restoreEpisodes = useMemo(() => {
    const ids = new Set(restoreIds);
    return activeCatalog.episodes.filter(item => ids.has(item.id) && !item.youtubeVideoId && !!item.audioUrl && activeCatalog.playlists.find(p => p.id === item.playlistId)?.availability !== "online-only" && (canDownload?.(item) ?? true));
  }, [activeCatalog.episodes, activeCatalog.playlists, restoreIds, canDownload]);

  const restoreDownloads = useCallback(async () => {
    if (restoreTask.current) return;
    const task: { canceled: boolean; episodeId?: string } = { canceled: false };
    restoreTask.current = task;
    setRestoreBusy(true);
    setRestoreNotice("");
    let done = 0;
    try {
      for (const episode of restoreEpisodes) {
        if (task.canceled) break;
        task.episodeId = episode.id;
        if (await player.download(episode)) done++;
        task.episodeId = undefined;
      }
      setRestoreNotice(`${done} of ${restoreIds.length} saved episodes available here. ${task.canceled ? "Restore canceled. " : ""}Missing or failed episodes can be retried online.`);
    } finally {
      restoreTask.current = null;
      setRestoreBusy(false);
    }
  }, [player, restoreEpisodes, restoreIds]);

  const cancelRestore = useCallback(() => {
    const task = restoreTask.current;
    if (task) { task.canceled = true; if (task.episodeId) player.cancelDownload(task.episodeId); }
  }, [player]);

  const downloadIndex = useMemo(() => new Map(player.downloads.map((item) => [item.episodeId, item])), [player.downloads]);

  const downloadPlaylist = useCallback(async (playlist: OfflinePlaylist, episodes: Episode[]) => {
    if (batchTask.current || !playlist.tracks.length) return;
    const task: { canceled: boolean; episodeId?: string } = { canceled: false };
    batchTask.current = task;
    setBatchNotice(null);
    setBatch({ id: playlist.id, done: 0, total: playlist.tracks.length });
    const byId = new Map(episodes.map((episode) => [episode.id, episode]));
    try {
      const result = await savePlaylistTracks(playlist, async (track) => {
        if (task.canceled) return false;
        const episode = byId.get(track.id);
        if (!episode) return false;
        task.episodeId = episode.id;
        try { return await player.download(episode); } finally { task.episodeId = undefined; }
      }, (done) => setBatch({ id: playlist.id, done, total: playlist.tracks.length }));
      // Save the playlist structure even after a partial failure, but only show bytes actually cached.
      if (result.complete > 0) {
        await rememberOfflinePlaylist(playlist);
        setOfflinePlaylists((items) => [playlist, ...items.filter((item) => item.id !== playlist.id)]);
      }
      if (result.complete !== result.total) {
        setBatchNotice({ id: playlist.id, text: `${result.complete} of ${result.total} episodes saved. ${task.canceled ? "Download canceled. " : ""}Retry to continue.` });
      }
    } catch {
      setBatchNotice({ id: playlist.id, text: "Couldn’t save the playlist. Any downloaded episodes are still in Downloads. Retry to continue." });
    } finally {
      batchTask.current = null;
      setBatch(null);
    }
  }, [player]);

  const cancelPlaylistDownload = useCallback(() => {
    const task = batchTask.current;
    if (task) { task.canceled = true; if (task.episodeId) player.cancelDownload(task.episodeId); }
  }, [player]);

  const continueListening = useMemo(() => activeCatalog.episodes.filter((episode) => {
    const state = player.states[episode.id];
    return state && state.progress > 0 && !state.completed;
  }).sort((a, b) => (player.states[b.id]?.lastPlayedAt ?? "").localeCompare(player.states[a.id]?.lastPlayedAt ?? "")), [activeCatalog.episodes, player.states]);

  const likedEpisodes = useMemo(() => activeCatalog.episodes.filter((episode) => player.states[episode.id]?.reaction === "like"), [activeCatalog.episodes, player.states]);
  const downloadedEpisodes = useMemo(() => {
    const byId = new Map(activeCatalog.episodes.map((episode) => [episode.id, episode]));
    return player.downloads.map((download) => {
      const episode = byId.get(download.episodeId);
      return episode ? { ...episode, youtubeVideoId: undefined, audioUrl: download.audioUrl } : {
        id: download.episodeId, podcastId: "", playlistId: "", title: download.title,
        description: "Downloaded for offline listening.", audioUrl: download.audioUrl,
        duration: 0, episodeNumber: 0, order: 0, publishedAt: download.downloadedAt,
        status: "published" as const,
      };
    });
  }, [activeCatalog.episodes, player.downloads]);
  const recentlyPlayed = useMemo(() => activeCatalog.episodes.filter((episode) => player.states[episode.id]?.lastPlayedAt).sort((a, b) => (player.states[b.id]?.lastPlayedAt ?? "").localeCompare(player.states[a.id]?.lastPlayedAt ?? "")).slice(0, 8), [activeCatalog.episodes, player.states]);

  const openEpisodeSearch = useMemo(() => {
    const term = searchText.trim().toLowerCase();
    if (!term) return [];
    return activeCatalog.episodes.filter((episode) => `${episode.title} ${episode.description}`.toLowerCase().includes(term));
  }, [activeCatalog.episodes, searchText]);
  const podcastSearch = useMemo(() => {
    const term = searchText.trim().toLowerCase();
    if (!term) return [];
    return activeCatalog.podcasts.filter((podcast) => `${podcast.title} ${podcast.description}`.toLowerCase().includes(term));
  }, [activeCatalog.podcasts, searchText]);
  const playlistSearch = useMemo(() => {
    const term = searchText.trim().toLowerCase();
    if (!term) return [];
    return activeCatalog.playlists.filter((playlist) => `${playlist.title} ${playlist.description}`.toLowerCase().includes(term));
  }, [activeCatalog.playlists, searchText]);

  function episodeList(items: Episode[], emptyTitle = "Nothing here yet", emptyText = "New episodes will appear here.", sharedEpisodeId?: string) {
    const mediaItems=items.map(episode=>({...episode,playlistTitle:activeCatalog.playlists.find(playlist=>playlist.id===episode.playlistId)?.title, playlistAvailability:activeCatalog.playlists.find(playlist=>playlist.id===episode.playlistId)?.availability}));
    return items.length ? <div className="episode-list">{mediaItems.map((episode) => <EpisodeRow key={episode.id} episode={episode} queue={mediaItems} shared={episode.id === sharedEpisodeId} embedded={embedded} onYoutube={playCatalogVideo} youtubeAvailable={youtube.visible && youtube.available} />)}</div> : <EmptyState title={emptyTitle} text={emptyText} />;
  }

  const categoryGroups = useMemo(() => {
    const sortedCategories = [...activeCatalog.categories].sort((a, b) => a.order - b.order);
    const validCategoryIds = new Set(sortedCategories.map((c) => c.id));
    const existingJapanese = sortedCategories.find((c) => c.name.trim().toLowerCase() === "japanese");
    const defaultJapaneseId = existingJapanese ? existingJapanese.id : "__default_japanese__";
    const groupMap = new Map<string, { id: string; name: string; status: Category["status"]; playlists: Playlist[] }>();
    if (!existingJapanese) {
      groupMap.set(defaultJapaneseId, { id: defaultJapaneseId, name: "Japanese", status: "published", playlists: [] });
    }
    for (const cat of sortedCategories) {
      groupMap.set(cat.id, { id: cat.id, name: cat.name, status: cat.status, playlists: [] });
    }
    for (const playlist of activeCatalog.playlists) {
      const targetId = playlist.categoryId && validCategoryIds.has(playlist.categoryId) ? playlist.categoryId : defaultJapaneseId;
      groupMap.get(targetId)?.playlists.push(playlist);
    }
    return Array.from(groupMap.values()).filter((group) => group.playlists.length > 0);
    }, [activeCatalog.categories, activeCatalog.playlists]); const homeContent = <section className="content-section home-playlists" aria-labelledby="home-playlists">
      <div className="section-heading"><div>
        <h1 id="home-playlists" className="home-playlists-title">Playlists</h1>
        {embedded && <p className="home-playlists-tip">Download episodes to listen offline in Pod.</p>}
        {loading ? <p role="status">Loading playlists…</p> : error ? <p role="status">{error}</p> : null}
      </div></div>
      {categoryGroups.length ? categoryGroups.map((group) => <HomeCategorySection key={group.id} group={group} onOpenPlaylist={(playlistId) => setView({ type: "playlist", playlistId })} />) : !loading && !error ? <EmptyState title="No playlists yet" text="Published playlists will appear here." /> : null}
    </section>;

  function renderSearch() {
    const hasQuery = Boolean(searchText.trim());
    return <><div className="page-title"><span className="eyebrow">Find your next lesson</span><h1>Search</h1></div><label className="search-box"><Search /><span className="sr-only">Search podcasts and episodes</span><input autoFocus value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="Search Tamil or English titles…" /></label>{hasQuery ? <div className="search-results">{podcastSearch.length ? <Section title="Podcasts"><div className="card-grid compact">{podcastSearch.map((podcast) => <CatalogCard key={podcast.id} {...podcast} meta={`${podcast.episodeCount} episodes`} onOpen={() => setView({ type: "podcast", podcastId: podcast.id })} />)}</div></Section> : null}{playlistSearch.length ? <Section title="Playlists"><div className="card-grid compact">{playlistSearch.map((playlist) => <CatalogCard key={playlist.id} {...playlist} meta={`${playlist.episodeCount} episodes`} badge={playlistAvailabilityBadge(playlist.availability)} badgeTone={normalizeAvailability(playlist.availability)}  onOpen={() => setView({ type: "playlist", playlistId: playlist.id })} />)}</div></Section> : null}<Section title="Episodes">{episodeList(openEpisodeSearch, "No matching episodes", "Try a shorter or different phrase.")}</Section></div> : <EmptyState title="Search Pod playlists &amp; episodes" text="Podcast titles, playlists, episodes and descriptions are searchable." />}</>;
  }

  function renderLibrary() {
    return <><div className="page-title"><span className="eyebrow">Stored only on this device</span><h1>Your Library</h1><p>No listener account is required.</p></div>{continueListening.length ? <Section title="Continue Listening">{episodeList(continueListening)}</Section> : null}<Section title="Liked Episodes">{episodeList(likedEpisodes, "No liked episodes", "Use the thumbs-up button while listening.")}</Section><Section title="Listening History">{episodeList(recentlyPlayed, "No listening history", "Play an episode and it will appear here.")}</Section></>;
  }

  function renderDownloads() {
    const playlists = offlinePlaylists.filter(p => !(player.isOnlineOnly?.({id:"", playlistId:p.id} as Episode) ?? activeCatalog.playlists.find(item => item.id === p.id)?.availability === "online-only")).map((playlist) => ({ playlist, count: availableOfflineTracks(playlist, downloadIndex).filter(track => !player.isOnlineOnly?.({id:track.id, playlistId:playlist.id} as Episode)).length })).filter(({ count }) => count > 0);
    return <><div className="page-title"><span className="eyebrow">In-app offline listening</span><h1>Downloads</h1><p>Audio stays inside this browser or installed app.</p></div><DeviceStorageDetails downloads={player.downloads.length} />
      {embedded ? (savedLink ? <Section title="Portable saved list" description="Copy this Pod link into a Study Desktop note before backing up. Open it in standalone Pod to restore these episodes. Audio is not included in the link.">
        <input aria-label="Pod backup link" readOnly value={savedLink} onFocus={event => event.currentTarget.select()} style={{ width: "100%", minHeight: 44 }} />
      </Section> : player.downloads.length ? <p role="status">Too many saved episodes for a single portable URL.</p> : null) : null}
      {restoreIds.length ? <Section title="Restore saved Pod episodes" description={`${restoreEpisodes.length} of ${restoreIds.length} episodes match the current catalog. If storage is separate, download again once online.`}>
        {restoreBusy ? <button className="playlist-back" onClick={cancelRestore}>Cancel restore</button> : <button className="playlist-back" disabled={!restoreEpisodes.length || loading} onClick={() => void restoreDownloads()}><Download /> Restore offline downloads</button>}
      </Section> : null}
      {restoreNotice ? <p role="status">{restoreNotice}</p> : null}
      {playlists.length ? <Section title="Downloaded playlists"><div className="downloaded-playlists">{playlists.map(({ playlist, count }) => (
        <button key={playlist.id} className="downloaded-playlist" onClick={() => setView({ type: "offlinePlaylist", playlistId: playlist.id })} aria-label={`Open offline playlist ${playlist.title}`}>
          <Download aria-hidden="true" /><span><strong>{playlist.title}</strong><small>{count < playlist.tracks.length ? `${count} of ${playlist.tracks.length} saved` : `${count} episode${count === 1 ? "" : "s"} saved`}</small></span>
        </button>
      ))}</div></Section> : null}
      <Section title={`${downloadedEpisodes.length} downloaded episode${downloadedEpisodes.length === 1 ? "" : "s"}`}>{episodeList(downloadedEpisodes, "Nothing downloaded", "Download a playlist or episode to listen offline.")}</Section>
    </>;
  }

  function renderOfflinePlaylist(id: string) {
    const playlist = offlinePlaylists.find((item) => item.id === id);
    const restricted = player.isOnlineOnly?.({ id: "", playlistId: id } as Episode) ?? activeCatalog.playlists.find(item => item.id === id)?.availability === "online-only";
    const saved = playlist && !restricted ? availableOfflineTracks(playlist, downloadIndex).filter(track => !player.isOnlineOnly?.({id:track.id, playlistId:id} as Episode)) : [];
    const episodes = saved.map((track, index): Episode => ({
      ...track, playlistId: id, podcastId: "", status: "published", publishedAt: "",
      description: track.title, episodeNumber: index + 1, order: index + 1,
    }));
    return <section className="content-section playlist-view" aria-labelledby="offline-playlist-title">
      <button className="playlist-back" onClick={backFromDetail}><ArrowLeft aria-hidden="true" /> Downloads</button>
      <div className="section-heading"><div><h1 id="offline-playlist-title" className="home-playlists-title">{playlist?.title ?? "Offline playlist"}</h1>
      {playlist && saved.length < playlist.tracks.length ? <p>{saved.length} of {playlist.tracks.length} episodes available offline</p> : null}</div></div>
      {restricted ? <p>This playlist is online only. Previously saved copies are retained in Downloads.</p> : episodeList(episodes, "No episodes saved", "Download the playlist again when you’re online.")}
    </section>;
  }

  function renderPodcast(podcastId: string) {
    const podcast = activeCatalog.podcasts.find((item) => item.id === podcastId);
    if (!podcast) return <EmptyState title="Podcast unavailable" text="This podcast may be unpublished." />;
    const playlists = activeCatalog.playlists.filter((item) => item.podcastId === podcast.id);
    const episodes = activeCatalog.episodes.filter((item) => item.podcastId === podcast.id);
    return <><section className="collection-hero"><CoverArt {...podcast} size="hero" /><div><span className="eyebrow">Podcast</span><h1>{podcast.title}</h1><p>{podcast.description}</p><strong>{playlists.length} playlists · {episodes.length} episodes</strong>{episodes.length ? <button onClick={() => { const first=episodes[0]; if(first?.youtubeVideoId)playCatalogVideo(first); else if(first)void player.playEpisode(first, episodes); }} disabled={!!episodes[0]?.youtubeVideoId && !youtube.available}><Headphones /> Play latest</button> : null}</div></section><Section title="Playlists"><div className="card-grid">{playlists.map((playlist) => <CatalogCard key={playlist.id} {...playlist} meta={`${playlist.episodeCount} episodes`} badge={playlistAvailabilityBadge(playlist.availability)} badgeTone={normalizeAvailability(playlist.availability)} onOpen={() => setView({ type: "playlist", playlistId: playlist.id })} />)}</div></Section><Section title="All Episodes">{episodeList(episodes, "No episodes yet", "Published episodes will appear here.")}</Section></>;
  }

  function renderPlaylist(playlistId: string, sharedEpisodeId?: string) {
    const playlist = activeCatalog.playlists.find((item) => item.id === playlistId);
    if (!playlist) return <EmptyState title="Playlist unavailable" text="This playlist may be unpublished." />;
    const episodes = sortPlaylistItems(activeCatalog.episodes.filter((item) => item.playlistId === playlist.id));
    const offline = makeOfflinePlaylist(playlist, episodes);
    const saved = offlinePlaylists.find((item) => item.id === playlistId);
    const ready = offline.tracks.length > 0 && sameOfflinePlaylist(saved, offline) && availableOfflineTracks(offline, downloadIndex).length === offline.tracks.length;
    const activeBatch = batch?.id === playlistId ? batch : null;
    const notice = batchNotice?.id === playlistId ? batchNotice.text : null;
    return <section className="content-section playlist-view" aria-labelledby="playlist-title">
      <button className="playlist-back" onClick={backFromDetail}><ArrowLeft aria-hidden="true" /> Playlists</button>
      <div className="section-heading"><div><h1 id="playlist-title" className="home-playlists-title">{playlist.title}</h1>{playlist.playlistDate ? <p><time dateTime={playlist.playlistDate}>{formatPlaylistDate(playlist.playlistDate)}</time></p> : null}</div></div>
      <p className="playlist-availability-subtext">{playlist.status !== "published" ? <><span className="availability-badge is-draft">Unpublished</span>{" "}</> : null}<span className={`availability-badge is-${normalizeAvailability(playlist.availability)}`}>{playlistAvailabilityBadge(playlist.availability)}</span> <span>{playlistAvailabilityMessage(playlist.availability)}</span></p>
      {offline.tracks.length ? <div className="playlist-download-controls">
        {ready && !activeBatch ? (
          <button className="playlist-back playlist-download is-ready" onClick={() => setView({ type: "offlinePlaylist", playlistId })}><CircleCheck aria-hidden="true" /> Downloaded · Open offline</button>
        ) : (
          <button className="playlist-back playlist-download" disabled={Boolean(batch)} onClick={() => void downloadPlaylist(offline, episodes)}><Download aria-hidden="true" /> {activeBatch ? "Downloading playlist…" : notice ? "Retry playlist download" : "Download playlist"}</button>
        )}
        {activeBatch ? <><span role="status">{activeBatch.done} of {activeBatch.total} saved</span><button className="playlist-back" onClick={cancelPlaylistDownload}>Cancel playlist download</button></> : notice ? <span role="status">{notice}</span> : null}
      </div> : null}
      {episodeList(episodes, "No episodes yet", "Published episodes will appear here.", sharedEpisodeId)}
    </section>;
  }

  function renderSharedEpisode(id: string) {
    const target = resolveSharedEpisode(activeCatalog, id);
    if (target) return renderPlaylist(target.playlist.id, target.episode.id);
    return <section className="content-section">
      <button className="playlist-back" onClick={backFromDetail}><ArrowLeft aria-hidden="true" /> Playlists</button>
      <div role="status"><h1>Shared episode</h1><p>{loading ? "Loading shared episode…" : "This episode is not available in the current catalog. It may have been removed or may still be loading."}</p></div>
    </section>;
  }

  const visibleNav = navItems;
  const navView = view.type === "offlinePlaylist" ? "downloads" : view.type==="playlist"||view.type==="podcast"||view.type==="sharedEpisode"?rootView:view.type;
  const content = view.type === "youtube" || view.type === "savedYoutube" ? null : view.type === "home" ? homeContent : view.type === "search" ? renderSearch() : view.type === "library" ? renderLibrary() : view.type === "downloads" ? renderDownloads() : view.type === "offlinePlaylist" ? renderOfflinePlaylist(view.playlistId) : view.type === "podcast" ? renderPodcast(view.podcastId) : view.type === "sharedEpisode" ? renderSharedEpisode(view.episodeId) : renderPlaylist(view.playlistId);

  return (
    <div className={(player.current || activeVideo ? "app-shell has-player" : "app-shell")+(videoDocked?" has-video-dock":"")+(player.current && !activeVideo ? " has-audio-dock" : "")}>
      <aside className="sidebar"><div className="brand"><span><Headphones /></span><strong>Pod</strong></div><nav aria-label="Main navigation">{visibleNav.map(({ type, label, icon: Icon }) => <button key={type} className={navView === type ? "active" : ""} aria-current={navView === type ? "page" : undefined} onClick={() => setView({ type })}><Icon />{label}</button>)}{savedMeta.visible && <button className={navView === "savedYoutube" ? "active" : ""} aria-current={navView === "savedYoutube" ? "page" : undefined} onClick={() => setView({ type: "savedYoutube" })}><Bookmark />Saved</button>}{youtube.visible && <button className={navView === "youtube" ? "active" : ""} aria-current={navView === "youtube" ? "page" : undefined} onClick={openYoutube}><PlaySquare />YouTube</button>}</nav><div className="sidebar-footer"><a href="/youtube/privacy">Privacy &amp; terms</a><small>{loading ? "Syncing catalog…" : error ? "Catalog unavailable" : "Live catalog"}</small></div></aside>
      <main className="main-content"><OfflineBanner embedded={embedded} /><header className="topbar"><button className="mobile-brand" onClick={() => setView({ type: "home" })}><Headphones /> Pod</button><div className="topbar-actions">{savedMeta.isAdmin && <button type="button" className="admin-listener-logout" aria-label="Sign out admin" title="Sign out admin" onClick={() => void adminLogout()}><LogOut size={18} aria-hidden="true" /></button>}{!embedded && <InstallPodButton />}<ThemePicker listener /></div></header><div className="content-wrap">{content}{(view.type === "youtube" || view.type === "savedYoutube" || activeVideo || catalogVideo) && <YoutubePanel availability={youtube} remote={embedded} showDiscovery={view.type === "youtube"} showSaved={view.type === "savedYoutube"} savedVisible={savedMeta.visible} cloudSaved={savedMeta.items} isAdmin={savedMeta.isAdmin} onCloudSavedChange={(items: YoutubeResult[]) => setSavedMeta(prev => ({ ...prev, items }))} videoOwned={!!activeVideo} controllerRef={videoController} onVideoIntent={pauseForVideo} onVideoSelected={handleVideoSelected} onVideoUnavailable={clearVideo} onDockChange={setVideoDocked} onPresentationChange={onVideoPresentation} onBack={() => setView({type:"home"})} />}</div></main>
      <nav className={"mobile-nav" + (savedMeta.visible && youtube.visible ? " youtube-six-nav" : savedMeta.visible || youtube.visible ? " youtube-five-nav" : "")} aria-label="Mobile navigation">{visibleNav.map(({ type, label, icon: Icon }) => <button key={type} className={navView === type ? "active" : ""} aria-current={navView === type ? "page" : undefined} onClick={() => setView({ type })}><Icon /><span>{label}</span></button>)}{savedMeta.visible && <button className={navView === "savedYoutube" ? "active" : ""} aria-current={navView === "savedYoutube" ? "page" : undefined} onClick={() => setView({ type: "savedYoutube" })}><Bookmark /><span>Saved</span></button>}{youtube.visible && <button className={navView === "youtube" ? "active" : ""} aria-current={navView === "youtube" ? "page" : undefined} onClick={openYoutube}><PlaySquare /><span>YouTube</span></button>}</nav>
      {!activeVideo && <><MiniPlayer /><NowPlaying /></>}
    </div>
  );
}




