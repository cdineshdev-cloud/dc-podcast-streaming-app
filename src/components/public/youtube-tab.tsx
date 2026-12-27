"use client";
import "./pod-listener.css";
import "./youtube-tab.css";
import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Download, Headphones, Home, Library, Search, PlaySquare, Link2, X, ChevronDown, ExternalLink } from "lucide-react";
import { ThemePicker } from "./theme-picker";
import { parseYoutubeVideo, youtubeVideoId, youtubeWatchUrl, youtubeThumbnail, PODCAST_DISCOVERY_QUERY, PODCAST_TOPICS, youtubeResumePosition, type YoutubeResult } from "@/lib/youtube-link";
import { useYoutubeAvailability } from "./youtube-availability";
import { OfficialYoutubePlayer } from "./official-youtube-player";
import { setVideoPanelActive } from "@/lib/youtube-remote";

const navigation = [
  { label: "Home", Icon: Home, path: "/" }, { label: "Search", Icon: Search, path: "/?view=search" },
  { label: "Library", Icon: Library, path: "/?view=library" }, { label: "Downloads", Icon: Download, path: "/?view=downloads" },
];
// Full-document navigation preserves independent playback lifecycles.
const navigate = (path: string) => window.location.assign(new URL(path, window.location.origin).href);
function YoutubeNavigation({ mobile = false, visible }: { mobile?: boolean; visible: boolean }) {
  return <nav className={mobile ? "mobile-nav youtube-five-nav" : undefined} aria-label={mobile ? "Mobile navigation" : "Main navigation"}>
    {navigation.map(({ label, Icon, path }) => <button key={label} onClick={() => navigate(path)}><Icon aria-hidden="true" /><span>{label}</span></button>)}
    {visible && <button className="active" aria-current="page"><PlaySquare aria-hidden="true" /><span>YouTube</span></button>}
  </nav>;
}
async function youtubeRequest(body: unknown, signal: AbortSignal) {
  const response = await fetch("/api/youtube", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store", credentials: "omit", signal });
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "YouTube is unavailable.");
  return data;
}
const topics = PODCAST_TOPICS.map(topic => topic.label);
function readResults(data: unknown): YoutubeResult[] {
  if (!data || typeof data !== "object" || !("results" in data) || !Array.isArray(data.results)) return [];
  const seen = new Set<string>();
  return data.results.flatMap((item: unknown) => {
    if (!item || typeof item !== "object") return [];
    const x = item as Partial<YoutubeResult>;
    if (typeof x.id !== "string" || !youtubeVideoId.test(x.id) || typeof x.title !== "string" || typeof x.channel !== "string" || seen.has(x.id)) return [];
    seen.add(x.id);
    const thumbnail = youtubeThumbnail(x.thumbnail, x.id);
    return [{ id: x.id, title: x.title, channel: x.channel, ...(thumbnail ? { thumbnail } : {}) }];
  }).slice(0, 12);
}
export function YoutubePanel({ onBack, onVisibilityChange, remote = false }: { onBack?: () => void; onVisibilityChange?: (visible: boolean) => void; remote?: boolean } = {}) {
  const [query, setQuery] = useState(""), [link, setLink] = useState(""), [results, setResults] = useState<YoutubeResult[]>([]), [selected, setSelected] = useState<{ id: string; title: string; approved: boolean; resumeSeconds: number } | null>(null), [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const [visible, setVisible] = useState(true);
  const [feed, setFeed] = useState<YoutubeResult[]>([]), [feedError, setFeedError] = useState("");
  const [feedBusy, setFeedBusy] = useState(false), [searched, setSearched] = useState(false);
  const [suggesting, setSuggesting] = useState(false), [linkOpen, setLinkOpen] = useState(false);
  const feedPending = useRef<AbortController | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const playerDialog = useRef<HTMLDialogElement>(null);
  const linkTrigger = useRef<HTMLButtonElement>(null);
  const pending = useRef<AbortController | null>(null);
  const frameBox = useRef<HTMLDivElement>(null);
  useEffect(() => { if(remote){setVideoPanelActive(true);return ()=>setVideoPanelActive(false);} },[remote]);
  const [largeEnough, setLargeEnough] = useState(false), [inView, setInView] = useState(false);
  const [activeAllowed, setActiveAllowed] = useState(false);
  const stopVideo = useCallback(() => {
    pending.current?.abort();
    feedPending.current?.abort();
    setActiveAllowed(false);
  }, []);
  const disableVideo = useCallback(() => { stopVideo(); setSelected(null); }, [stopVideo]);
  const status = useYoutubeAvailability(true, 15_000, disableVideo);
  useEffect(() => { onVisibilityChange?.(status.visible); }, [status.visible, onVisibilityChange]);
  const loadFeed = useCallback(async () => {
    feedPending.current?.abort();
    const controller = new AbortController(); feedPending.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 12_000);
    setFeedBusy(true); setFeedError("");
    try {
      const data = await youtubeRequest({ action: "search", query: PODCAST_DISCOVERY_QUERY }, controller.signal);
      if (!controller.signal.aborted && document.visibilityState === "visible") setFeed(readResults(data));
    } catch {
      if (feedPending.current === controller && document.visibilityState === "visible") setFeedError("Recommendations are unavailable. Try again.");
    } finally {
      window.clearTimeout(timer);
      if (feedPending.current === controller) { feedPending.current = null; setFeedBusy(false); }
    }
  }, []);
  useEffect(() => {
    if (!status.visible || !status.available) return;
    // One non-personalized topic query per opening, not a request per typed character.
    const task = window.setTimeout(() => { if (document.visibilityState === "visible") void loadFeed(); }, 0);
    return () => { window.clearTimeout(task); feedPending.current?.abort(); };
  }, [status.visible, status.available, loadFeed]);
  useEffect(() => {
    if (!linkOpen || !status.visible || !dialogRef.current) return;
    const dialog = dialogRef.current;
    if (!dialog.open) {
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
    }
    dialog.querySelector("input")?.focus();
  }, [linkOpen, status.visible]);
  const closeLink = () => {
    if (dialogRef.current?.open && typeof dialogRef.current.close === "function") dialogRef.current.close();
    setLinkOpen(false);
    linkTrigger.current?.focus();
  };
  useEffect(() => {
    const check = () => { setVisible(document.visibilityState === "visible"); if (document.visibilityState !== "visible") stopVideo(); };
    const leave = stopVideo;
    document.addEventListener("visibilitychange", check); window.addEventListener("pagehide", leave);
    return () => { pending.current?.abort(); document.removeEventListener("visibilitychange", check); window.removeEventListener("pagehide", leave); };
  }, [stopVideo]);
  useEffect(() => {
    if (!selected || !status.visible || !playerDialog.current) return;
    const dialog = playerDialog.current;
    if (!dialog.open) {
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
    }
  }, [selected, status.visible]);
  const closePlayer = () => {
    if (playerDialog.current?.open && typeof playerDialog.current.close === "function") playerDialog.current.close();
    setSelected(null); setActiveAllowed(false); setInView(false); setLargeEnough(false);
  };
  useEffect(() => {
    if (!frameBox.current || !selected?.approved) return;
    const box = frameBox.current;
    const isFullscreen=()=>!!document.fullscreenElement&&box.contains(document.fullscreenElement);
    const size = () => { if(isFullscreen()){setLargeEnough(true);return;}const r = box.getBoundingClientRect(); setLargeEnough(r.width >= 200 && r.height >= 200); if (r.width < 200 || r.height < 200) stopVideo(); };
    const observer = new ResizeObserver(size); observer.observe(box); size();
    const intersection = new IntersectionObserver(([entry]) => {
      const show = isFullscreen() || (entry.isIntersecting && entry.intersectionRatio >= .5);
      if (show) setInView(true);
    }, { threshold: [.5] });
    intersection.observe(box);
    // The modal owns scroll position; the actual iframe pauses when scrolled out of view.
    return () => { observer.disconnect(); intersection.disconnect(); };

  }, [selected, stopVideo]);
  async function request(action: "search" | "lookup", value: string) {
    if (action === "lookup" && selected?.id === value && activeAllowed && inView) return;
    pending.current?.abort();
    const controller = new AbortController(); pending.current = controller;
    let timedOut = false;
    const timeout = window.setTimeout(() => { timedOut = true; controller.abort(); }, 12_000);
    if (action === "search") { setSearched(true); setResults([]); setSuggesting(false); }
    setBusy(true); setMessage(""); setActiveAllowed(false); setInView(false); setLargeEnough(false); setSelected(null);
    try {
      const data = await youtubeRequest(action === "search" ? { action, query: value } : { action, id: value }, controller.signal);
      if (controller.signal.aborted || document.visibilityState !== "visible") return;
      if (action === "search") {
        const found = readResults(data);
        setResults(found);
        if (!found.length) setMessage("No YouTube videos matched this search.");
      } else {
        setSelected({ id: value, title: typeof data.title === "string" ? data.title : "YouTube video", approved: data.id === value && data.approved === true, resumeSeconds: youtubeResumePosition(value) });
        setActiveAllowed(data.id === value && data.approved === true);
      }
    } catch (error) {
      if (!controller.signal.aborted || (timedOut && pending.current === controller && document.visibilityState === "visible")) {
        if (action === "lookup") setSelected({ id: value, title: "YouTube video", approved: false, resumeSeconds: youtubeResumePosition(value) });
        setMessage(timedOut ? "YouTube request timed out. Try again or open a video on YouTube." : error instanceof Error ? error.message : "YouTube is unavailable.");
      }
    } finally {
      window.clearTimeout(timeout);
      if (pending.current === controller) { pending.current = null; setBusy(false); }
    }
  }
  const parsedLink = parseYoutubeVideo(link);
  const frame = Boolean(status.visible && status.available && visible && activeAllowed && selected?.approved && largeEnough && inView);
  const cards = searched ? results : feed;
  const selectedIndex = selected ? cards.findIndex(item => item.id === selected.id) : -1;
  const adjacent = (step: number) => { const item = cards[selectedIndex + step]; if (selectedIndex >= 0 && item && !busy && status.available) void request("lookup", item.id); };
  const back = onBack ?? (() => navigate("/"));
  const trimmed = query.trim();
  const suggestions = [...new Set([
    ...topics.filter(topic => !trimmed || topic.toLowerCase().includes(trimmed.toLowerCase())),
    ...(trimmed ? [trimmed, trimmed + " podcast", trimmed + " interview", trimmed + " explained"] : []),
  ])].filter(topic => topic.length >= 2 && topic.length <= 100).slice(0, 6);
  const submitSearch = (value: string) => { if (status.available && !busy && value.trim().length >= 2) { setQuery(value); void request("search", value.trim()); } };
  return <section className="content-section youtube-panel">
    {!status.visible ? <><p role="status">YouTube is disabled or unavailable.</p><button className="playlist-back" onClick={back}><ArrowLeft /> Back to Pod</button></> : <>
      <div className="youtube-discovery-header">
        <div className="youtube-search-area" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setSuggesting(false); }}>
          <form className="youtube-form youtube-search-form" onSubmit={event => { event.preventDefault(); submitSearch(query); }}>
            <label className="youtube-sr-only" htmlFor="youtube-search">Search YouTube</label>
            <div><input id="youtube-search" maxLength={100} value={query} onFocus={() => setSuggesting(true)} onChange={e => { setQuery(e.target.value); setSuggesting(true); }} onKeyDown={e => { if (e.key === "Escape") setSuggesting(false); }} disabled={!status.available} placeholder="Search YouTube" autoComplete="off" />
              {query && <button type="button" className="youtube-icon-button" aria-label="Clear search" disabled={busy} onClick={() => { setQuery(""); setSearched(false); setSuggesting(false); }}><X size={19} /></button>}
              <button type="submit" className="youtube-icon-button" aria-label="Search" disabled={!status.available || busy || trimmed.length < 2}><Search size={21} /></button></div>
          </form>
          {suggesting && status.available && suggestions.length > 0 && <div className="youtube-suggestions" aria-label="Search suggestions">
            {suggestions.map(text => <button key={text} type="button" onClick={() => submitSearch(text)} disabled={busy}><Search size={17} aria-hidden="true" />{text}</button>)}
          </div>}
        </div>
        <button type="button" ref={linkTrigger} className="youtube-icon-button youtube-link-trigger" aria-label="Open video link" title="Open video link" onClick={() => setLinkOpen(true)}><Link2 size={22} aria-hidden="true" /></button>
      </div>

      {!status.available && <p role="status">YouTube search and embedded playback are not configured. You can still open a video link on YouTube.</p>}
      {linkOpen && <dialog className="youtube-link-dialog" ref={dialogRef} aria-labelledby="youtube-link-title" onCancel={event => { event.preventDefault(); closeLink(); }}>
        <div className="youtube-dialog-heading"><h2 id="youtube-link-title">Open video link</h2><button type="button" className="youtube-icon-button" aria-label="Close link dialog" onClick={closeLink}><X size={21} /></button></div>
        <form className="youtube-form" onSubmit={event => { event.preventDefault(); if (parsedLink && status.available && !busy) { closeLink(); void request("lookup", parsedLink); } }}>
          <label htmlFor="youtube-link">YouTube or YouTube Music video link</label><input id="youtube-link" maxLength={512} value={link} onChange={e => setLink(e.target.value)} placeholder="Paste a watch link" />
          {link.trim() && !parsedLink && <small>Enter a valid YouTube video link.</small>}
          <div className="youtube-result-actions"><button type="button" onClick={closeLink}>Cancel</button><button disabled={!status.available || busy || !parsedLink}>Watch</button></div>
          {parsedLink && <a href={youtubeWatchUrl(parsedLink)!} target="_blank" rel="noopener">Open on YouTube</a>}
        </form>
      </dialog>}
      {busy && <p role="status">Checking YouTube…</p>}{message && <p role="status">{message}</p>}
      {selected && <dialog ref={playerDialog} className="youtube-now-playing" aria-label="YouTube Now Playing" onCancel={event => { event.preventDefault(); closePlayer(); }}>
        <header className="youtube-now-header"><button className="youtube-icon-button" aria-label="Close player" title="Back to videos" onClick={closePlayer}><ChevronDown size={24} /></button><strong>Now Playing</strong><a className="youtube-icon-button" href={youtubeWatchUrl(selected.id)!} target="_blank" rel="noopener" aria-label="Open on YouTube" title="Open on YouTube"><ExternalLink size={20}/></a></header>
        <div className="youtube-now-body">
          {selected.approved && <div ref={frameBox} className="youtube-frame-box">{frame ? <OfficialYoutubePlayer key={selected.id} id={selected.id} title={selected.title} resumeSeconds={selected.resumeSeconds} remote={remote} canPrevious={selectedIndex > 0} canNext={selectedIndex >= 0 && selectedIndex < cards.length - 1} onAdjacent={adjacent} /> : <div className="youtube-player-placeholder"><p>Video paused or player area unavailable.</p><button onClick={() => void request("lookup", selected.id)} disabled={busy}>Check and watch again</button></div>}</div>}
          {!selected.approved && <div className="youtube-unavailable"><h2>{selected.title}</h2><p>Embedded playback is unavailable for this video.</p><a href={youtubeWatchUrl(selected.id)!} target="_blank" rel="noopener">Open on YouTube</a></div>}
        </div>
      </dialog>}
      <div className="youtube-topics" aria-label="Explore topics">{PODCAST_TOPICS.map(topic => <button key={topic.label} type="button" disabled={!status.available || busy} onClick={() => submitSearch(topic.query)}>{topic.label}</button>)}</div>
      <section aria-label={searched ? "YouTube search results" : "Podcast recommendations"} className="youtube-results">
        <div className="youtube-results-heading"><h2>{searched ? "Search results" : "Discover podcasts"}</h2><a className="youtube-source-credit" href="https://www.youtube.com/" target="_blank" rel="noopener" aria-label="Content from YouTube"><Image src="/youtube-icon-red-20.svg" alt="" width={22} height={16} unoptimized /><span>YouTube</span></a>{searched && <button type="button" disabled={busy} onClick={() => { setSearched(false); setQuery(""); setSuggesting(false); setMessage(""); }}>See recommendations</button>}</div>
        {!searched && <><small>Handpicked topics for Tamil and Indian learners: mindset, study and lifestyle.</small>{feedBusy && <p role="status">Loading recommendations…</p>}{feedError && <p role="status">{feedError} <button disabled={feedBusy || !status.available} onClick={() => void loadFeed()}>Retry</button></p>}{!feedBusy && !feedError && status.available && !feed.length && <p>No recommendations yet. Try a topic above.</p>}</>}
        <div className="youtube-card-grid">{cards.map((item, index) => <article key={item.id}>
          <button type="button" className="youtube-card-watch" aria-label={"Watch " + item.title + " (result " + (index + 1) + ")"} disabled={busy || !status.available} onClick={() => void request("lookup", item.id)}>
            <span className="youtube-thumbnail">{item.thumbnail ? <Image src={item.thumbnail} alt="" width={320} height={180} loading="lazy" unoptimized /> : <PlaySquare aria-hidden="true" size={38} />}</span>
            <span className="youtube-card-copy"><strong>{item.title}</strong><small>{item.channel} · YouTube</small></span>
          </button>

        </article>)}</div>
      </section>
      <details className="youtube-privacy"><summary>YouTube privacy and terms</summary><p>Pod requests a non-personalized podcast recommendation query on opening this tab. When you submit Search or Watch, Pod sends only the search words or video ID to the YouTube Data API. Suggestions are generated locally, not YouTube autocomplete. Video thumbnails come from YouTube. Results are kept in memory temporarily. Your current tab remembers up to 30 video positions so reopening resumes near the previous position; they are not saved to your learning library, account or downloads. Pod does not collect your YouTube credentials. The official player receives your browser referrer and may collect playback and device data. By using this feature you agree to YouTube&apos;s terms. Pod audio and downloads stay separate.</p><p><a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener">YouTube Terms of Service</a> · <a href="https://policies.google.com/privacy" target="_blank" rel="noopener">Google Privacy Policy</a>{status.contact && <> · <a href={"mailto:" + status.contact}>Privacy contact</a></>}</p></details>
    </>}
  </section>;
}
export function YoutubeTab() {
  const [visible, setVisible] = useState(false);
  return <div className="app-shell youtube-shell">
    <aside className="sidebar"><div className="brand"><span><Headphones /></span><strong>Pod</strong></div><YoutubeNavigation visible={visible} /><div className="sidebar-footer"><ThemePicker showLabel /></div></aside>
    <main className="main-content"><header className="topbar"><button className="mobile-brand" onClick={() => navigate("/")}><Headphones /> Pod</button><div className="topbar-actions"><ThemePicker /></div></header>
      <div className="content-wrap"><YoutubePanel onBack={() => navigate("/")} onVisibilityChange={setVisible} /></div>
    </main><YoutubeNavigation mobile visible={visible} />
  </div>;
}


