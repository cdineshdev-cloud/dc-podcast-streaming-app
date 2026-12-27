"use client";
import "./pod-listener.css";
import "./youtube-tab.css";
import Image from "next/image";
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { ArrowLeft, Download, Headphones, Home, Library, Search, PlaySquare, Link2, X, ChevronDown, ExternalLink, MoreHorizontal } from "lucide-react";
import { ThemePicker } from "./theme-picker";
import { parseYoutubeVideo, youtubeVideoId, youtubeWatchUrl, youtubeThumbnail, PODCAST_DISCOVERY_QUERY, PODCAST_TOPICS, youtubeResumePosition, type YoutubeResult, type YoutubeAvailability } from "@/lib/youtube-link";
import { useYoutubeAvailability } from "./youtube-availability";
import { OfficialYoutubePlayer } from "./official-youtube-player";
import { subscribePodAudioIntent } from "@/lib/media-focus";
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
function readResults(data: unknown): YoutubeResult[] {
  if (!data || typeof data !== "object" || !("results" in data) || !Array.isArray(data.results)) return [];
  const seen = new Set<string>();
  return data.results.flatMap((item: unknown) => {
    if (!item || typeof item !== "object") return [];
    const x = item as Partial<YoutubeResult>;
    if (typeof x.id !== "string" || !youtubeVideoId.test(x.id) || typeof x.title !== "string" || typeof x.channel !== "string" || seen.has(x.id)) return [];
    seen.add(x.id);
    const thumbnail = youtubeThumbnail(x.thumbnail, x.id);
    const publishedAt=typeof x.publishedAt==="string"&&Number.isFinite(Date.parse(x.publishedAt))?x.publishedAt:undefined;
    return [{ id: x.id, title: x.title, channel: x.channel, ...(thumbnail ? { thumbnail } : {}), ...(publishedAt?{publishedAt}:{}) }];
  }).slice(0, 12);
}
export type YoutubeSelection = { id: string; title: string };
export type YoutubePanelController = { open: (id: string) => void };
export function YoutubePanel({ onBack, onVisibilityChange, remote = false, availability, showDiscovery = true, videoOwned = false, controllerRef, onVideoIntent, onVideoSelected, onVideoUnavailable }: {
  onBack?: () => void; onVisibilityChange?: (visible: boolean) => void; remote?: boolean; availability?: YoutubeAvailability; showDiscovery?: boolean;
  videoOwned?: boolean; controllerRef?: Ref<YoutubePanelController>; onVideoIntent?: () => void;
  onVideoSelected?: (video: YoutubeSelection) => void; onVideoUnavailable?: () => void;
} = {}) {
  const [query, setQuery] = useState(""), [link, setLink] = useState(""), [results, setResults] = useState<YoutubeResult[]>([]), [selected, setSelected] = useState<{ id: string; title: string; approved: boolean; resumeSeconds: number; playWhenVisible?: boolean } | null>(null), [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const [visible, setVisible] = useState(true);
  const [feed, setFeed] = useState<YoutubeResult[]>([]), [feedError, setFeedError] = useState("");
  const [feedBusy, setFeedBusy] = useState(false), [searched, setSearched] = useState(false), [shortMode,setShortMode]=useState(false), [feedLoaded,setFeedLoaded]=useState(false);
  const [suggesting, setSuggesting] = useState(false), [linkOpen, setLinkOpen] = useState(false), [playerMenu, setPlayerMenu] = useState(false);
  const feedPending = useRef<AbortController | null>(null);
  const suggestionPending = useRef<AbortController | null>(null);
  const suggestionTimes = useRef<number[]>([]);
  const [actualSuggestions, setActualSuggestions] = useState<{query:string;short:boolean;results:YoutubeResult[]} | null>(null);
  const [suggestionBusy, setSuggestionBusy] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const playerDialog = useRef<HTMLDialogElement>(null);
  const shortBody = useRef<HTMLDivElement>(null), shortCurrent = useRef<HTMLDivElement>(null);
  const shortTransition = useRef(false);
  const linkTrigger = useRef<HTMLButtonElement>(null);
  const pending = useRef<AbortController | null>(null);
  const frameBox = useRef<HTMLDivElement>(null);
  useEffect(() => { if(remote&&videoOwned){setVideoPanelActive(true);return ()=>setVideoPanelActive(false);} },[remote,videoOwned]);
  const [largeEnough, setLargeEnough] = useState(false), [inView, setInView] = useState(false);
  const [activeAllowed, setActiveAllowed] = useState(false);
  const stopVideo = useCallback(() => {
    pending.current?.abort();
    feedPending.current?.abort();
    suggestionPending.current?.abort();
    setActiveAllowed(false);
  }, []);
  const disableVideo = useCallback(() => { stopVideo(); setSelected(null); onVideoUnavailable?.(); }, [stopVideo,onVideoUnavailable]);
  useEffect(() => subscribePodAudioIntent(() => {
    pending.current?.abort(); setActiveAllowed(false); setSelected(null); setPlayerMenu(false); setBusy(false);
  }), []);
  const supplied = availability !== undefined;
  const ownStatus = useYoutubeAvailability(!supplied,20_000,disableVideo);
  const status = availability ?? ownStatus;
  useEffect(()=>{
    if(!supplied||status.checking||(status.visible&&status.available))return;
    const task=window.setTimeout(disableVideo,0);
    return()=>window.clearTimeout(task);
  },[supplied,status.checking,status.visible,status.available,disableVideo]);
  useEffect(() => { onVisibilityChange?.(status.visible); }, [status.visible, onVisibilityChange]);
  const loadFeed = useCallback(async () => {
    feedPending.current?.abort();
    const controller = new AbortController(); feedPending.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 24_000);
    setFeedBusy(true); setFeedError("");
    try {
      const data = await youtubeRequest({ action: "recommendations", query: PODCAST_DISCOVERY_QUERY }, controller.signal);
      if (!controller.signal.aborted && document.visibilityState === "visible") setFeed(readResults(data));
    } catch {
      if (feedPending.current === controller && document.visibilityState === "visible") setFeedError("Recommendations are unavailable. Try again.");
    } finally {
      window.clearTimeout(timer);
      if (feedPending.current === controller) { feedPending.current = null; setFeedBusy(false); setFeedLoaded(true); }
    }
  }, []);
  useEffect(() => {
    if (!status.visible || !status.available) return;
    // One non-personalized topic query per opening, not a request per typed character.
    const task = window.setTimeout(() => { if (document.visibilityState === "visible") void loadFeed(); }, 0);
    return () => { window.clearTimeout(task); feedPending.current?.abort(); };
  }, [status.visible, status.available, loadFeed]);
  const suggestionQuery = query.trim();
  useEffect(() => {
    suggestionPending.current?.abort();
    if (!showDiscovery || !suggesting || !status.available || !status.visible || suggestionQuery.length < 2) return;
    const task=window.setTimeout(() => {
      if(document.visibilityState!=="visible")return;
      const now=Date.now();
      suggestionTimes.current=suggestionTimes.current.filter(time=>now-time<60_000);
      if(suggestionTimes.current.length>=2)return;
      suggestionTimes.current.push(now);
      const controller=new AbortController();suggestionPending.current=controller;setSuggestionBusy(true);
      const timeout=window.setTimeout(()=>controller.abort(),8000);
      void youtubeRequest({action:shortMode?"shorts":"search",query:suggestionQuery},controller.signal).then(data=>{
        if(!controller.signal.aborted&&document.visibilityState==="visible")setActualSuggestions({query:suggestionQuery,short:shortMode,results:readResults(data)});
      }).catch(()=>{/* Show the exact typed search rather than invent suggestions. */}).finally(()=>{
        window.clearTimeout(timeout);
        if(suggestionPending.current===controller){suggestionPending.current=null;setSuggestionBusy(false);}
      });
    },1000);
    return()=>{window.clearTimeout(task);suggestionPending.current?.abort();};
  },[showDiscovery,suggesting,status.available,status.visible,suggestionQuery,shortMode]);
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
    setSelected(null); setPlayerMenu(false); setActiveAllowed(false); setInView(false); setLargeEnough(false);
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
  async function request(action: "search" | "shorts" | "lookup", value: string, playWhenVisible=false) {
    if (action === "lookup" && selected?.id === value && activeAllowed && inView) return;
    if (action === "lookup") { setSuggesting(false); onVideoIntent?.(); }
    pending.current?.abort();
    const controller = new AbortController(); pending.current = controller;
    let timedOut = false;
    const timeout = window.setTimeout(() => { timedOut = true; controller.abort(); }, 12_000);
    if (action !== "lookup") { setSearched(true); setShortMode(action==="shorts"); setResults([]); setSuggesting(false); }
    setBusy(true); setMessage(""); setActiveAllowed(false); setInView(false); setLargeEnough(false);
    if (!(action === "lookup" && shortMode && selected)) setSelected(null);
    try {
      const data = await youtubeRequest(action !== "lookup" ? { action, query: value } : { action, id: value }, controller.signal);
      if (controller.signal.aborted || document.visibilityState !== "visible") return;
      if (action !== "lookup") {
        const found = readResults(data);
        setResults(found);
        if (!found.length) setMessage("No YouTube videos matched this search.");
      } else {
        setSelected({ id: value, title: typeof data.title === "string" ? data.title : "YouTube video", approved: data.id === value && data.approved === true, resumeSeconds: youtubeResumePosition(value), playWhenVisible });
        setActiveAllowed(data.id === value && data.approved === true);
        if (data.id === value && data.approved === true) onVideoSelected?.({id:value,title:typeof data.title === "string"?data.title:"YouTube video"});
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
  useImperativeHandle(controllerRef, () => ({ open(id) { if(status.available && !busy) void request("lookup", id); } }));
  const parsedLink = parseYoutubeVideo(link);
  const frame = Boolean(status.visible && status.available && visible && activeAllowed && selected?.approved && largeEnough && inView);
  const cards = searched ? results : feed;
  const selectedIndex = selected ? cards.findIndex(item => item.id === selected.id) : -1;
  const adjacent = (step: number) => { const item = cards[selectedIndex + step]; if (selectedIndex >= 0 && item && !busy && status.available) void request("lookup", item.id); };
  const previousShort = selectedIndex > 0 ? cards[selectedIndex-1] : undefined;
  const nextShort = selectedIndex >= 0 ? cards[selectedIndex+1] : undefined;
  useEffect(() => {
    if(!shortMode||!selected?.id)return;
    shortTransition.current=true;
    const task=window.requestAnimationFrame(()=>{
      const body=shortBody.current,current=shortCurrent.current;
      if(body&&current)body.scrollTop=current.offsetTop;
      shortTransition.current=false;
    });
    return()=>window.cancelAnimationFrame(task);
  },[shortMode,selected?.id]);
  const scrollShort=(event:React.UIEvent<HTMLDivElement>)=>{
    if(!shortMode||busy||shortTransition.current||!shortCurrent.current)return;
    const body=event.currentTarget,delta=body.scrollTop-shortCurrent.current.offsetTop;
    if(Math.abs(delta)<body.clientHeight*.6)return;
    const step=delta>0?1:-1;
    if((step===1&&!nextShort)||(step===-1&&!previousShort))return;
    shortTransition.current=true;const next=step===1?nextShort:previousShort;if(next)void request("lookup",next.id,true);
  };
  const back = onBack ?? (() => navigate("/"));
  const trimmed = query.trim();
  const matchedSuggestions = actualSuggestions?.query === trimmed && actualSuggestions.short===shortMode ? actualSuggestions.results : [];
  const priorMatches = [...results,...feed].filter(item=>trimmed&&item.title.toLocaleLowerCase().includes(trimmed.toLocaleLowerCase()));
  const videoSuggestions = [...new Map([...matchedSuggestions,...priorMatches].map(item=>[item.id,item])).values()].slice(0,5);
  const submitSearch = (value: string) => {
    const search = value.trim();
    if(!status.available||busy||search.length<2)return;
    setQuery(value);setSuggesting(false);
    if(actualSuggestions?.query===search && actualSuggestions.short===shortMode && actualSuggestions.results.length){
      pending.current?.abort();setResults(actualSuggestions.results);setSearched(true);setMessage("");return;
    }
    void request(shortMode?"shorts":"search",search);
  };
  return <section className={"content-section youtube-panel"+(!showDiscovery?" youtube-panel-hidden":"")}>
    {showDiscovery && (!status.visible ? <><p role="status">{status.checking?"Connecting to YouTube…":status.connectionError?"Something went wrong. Check your connection and retry.":"Admin has turned off YouTube."}</p>{status.connectionError&&<button className="playlist-back" disabled={status.checking} onClick={()=>status.refresh?.()}>Retry</button>}<button className="playlist-back" onClick={back}><ArrowLeft /> Back to Pod</button></> : <>
      <div className="youtube-discovery-header">
        <div className="youtube-search-area" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setSuggesting(false); }}>
          <form className="youtube-form youtube-search-form" onSubmit={event => { event.preventDefault(); submitSearch(query); }}>
            <label className="youtube-sr-only" htmlFor="youtube-search">Search YouTube</label>
            <div><input id="youtube-search" maxLength={100} value={query} onFocus={() => setSuggesting(true)} onChange={e => { setQuery(e.target.value); setActualSuggestions(null); setSuggestionBusy(false); setSuggesting(true); }} onKeyDown={e => { if (e.key === "Escape") setSuggesting(false); }} disabled={!status.available} placeholder="Search YouTube" autoComplete="off" />
              {query && <button type="button" className="youtube-icon-button" aria-label="Clear search" disabled={busy} onClick={() => { setQuery(""); setSearched(false); setShortMode(false); setSuggesting(false); }}><X size={19} /></button>}
              <button type="submit" className="youtube-icon-button" aria-label="Search" disabled={!status.available || busy || trimmed.length < 2}><Search size={21} /></button></div>
          </form>
          {suggesting && status.available && <div className="youtube-suggestions" aria-label="Search suggestions">
            {trimmed.length>=2 && <button type="button" onClick={()=>submitSearch(trimmed)} disabled={busy}><Search size={17} aria-hidden="true"/><span>Search “{trimmed}”</span></button>}
            {trimmed ? <form className="youtube-suggestion-videos" onSubmit={event=>{event.preventDefault();const button=(event.nativeEvent as SubmitEvent).submitter;if(button instanceof HTMLButtonElement && youtubeVideoId.test(button.value))void request("lookup",button.value);}}>{videoSuggestions.map(item=><button key={item.id} type="submit" value={item.id} disabled={busy} aria-label={"Watch suggestion "+item.title}><PlaySquare size={17} aria-hidden="true"/><span>{item.title}<small>{item.channel}</small></span></button>)}</form> : PODCAST_TOPICS.slice(0,5).map(topic=><button key={topic.label} type="button" disabled={busy} onClick={()=>submitSearch(topic.query)}><Search size={17} aria-hidden="true"/>{topic.label}</button>)}
            {suggestionBusy && !videoSuggestions.length && <small role="status">Checking YouTube…</small>}
          </div>}
        </div>
        <button type="button" ref={linkTrigger} className="youtube-icon-button youtube-link-trigger" aria-label="Open video link" title="Open video link" onClick={() => setLinkOpen(true)}><Link2 size={22} aria-hidden="true" /></button>
      </div>

      {!status.available && <p role="status">{status.checking?"Connecting to YouTube…":"Something went wrong. YouTube is temporarily unavailable."}{!status.checking&&<button onClick={()=>status.refresh?.()}>Retry</button>}</p>}
      {linkOpen && <dialog className="youtube-link-dialog" ref={dialogRef} aria-labelledby="youtube-link-title" onCancel={event => { event.preventDefault(); closeLink(); }}>
        <div className="youtube-dialog-heading"><h2 id="youtube-link-title">Open video link</h2><button type="button" className="youtube-icon-button" aria-label="Close link dialog" onClick={closeLink}><X size={21} /></button></div>
        <form className="youtube-form" onSubmit={event => { event.preventDefault(); if (parsedLink && status.available && !busy) { closeLink(); if(link.includes("/shorts/"))setShortMode(true); void request("lookup", parsedLink); } }}>
          <label htmlFor="youtube-link">YouTube or YouTube Music video link</label><input id="youtube-link" maxLength={512} value={link} onChange={e => setLink(e.target.value)} placeholder="Paste a watch link" />
          {link.trim() && !parsedLink && <small>Enter a valid YouTube video link.</small>}
          <div className="youtube-result-actions"><button type="button" onClick={closeLink}>Cancel</button><button disabled={!status.available || busy || !parsedLink}>Watch</button></div>
          {parsedLink && <a href={youtubeWatchUrl(parsedLink)!} target="_blank" rel="noopener">Open on YouTube</a>}
        </form>
      </dialog>}
      {busy && <p role="status">Checking YouTube…</p>}{message && <p role="status">{message}</p>}
      <div className="youtube-mode-switch" role="group" aria-label="Video categories">
        <button type="button" aria-pressed={!shortMode&&!searched} onClick={()=>{setSearched(false);setShortMode(false);setQuery("");setSuggesting(false);setMessage("");}}>For you</button>
        <button type="button" aria-pressed={shortMode} disabled={!status.available||busy} onClick={()=>{setQuery("");void request("shorts","Tamil Indian study habits podcast clips");}}><PlaySquare size={17}/> Shorts</button>
        <button type="button" aria-pressed={!shortMode&&searched} disabled={!status.available||busy} onClick={()=>{setQuery("");void request("search","Indian podcasts learning life habits");}}>Podcasts</button>
      </div>
      <div className="youtube-topics" aria-label="Explore topics">{PODCAST_TOPICS.map(topic => <button key={topic.label} type="button" disabled={!status.available || busy} onClick={() => submitSearch(topic.query)}>{topic.label}</button>)}</div>
      <section aria-label={searched ? "YouTube search results" : "Podcast recommendations"} className={"youtube-results"+(shortMode?" youtube-shorts-results":"")}>
        <div className="youtube-results-heading"><h2>{shortMode ? "Short videos" : searched ? "Search results" : "Latest podcasts"}</h2>{searched && <button type="button" disabled={busy} onClick={() => { setSearched(false); setShortMode(false); setQuery(""); setSuggesting(false); setMessage(""); }}>See recommendations</button>}</div>
        {!searched && <>{feedError && <p role="status">{feedError} <button disabled={feedBusy || !status.available} onClick={() => void loadFeed()}>Retry</button></p>}{feedLoaded&&!feedBusy&&!feedError&&status.available&&!feed.length&&<p>No recommendations returned. <button onClick={()=>void loadFeed()}>Retry</button></p>}</>}
        {status.available&&((!searched&&(!feedLoaded||feedBusy)&&!feed.length)||(searched&&busy&&!results.length))&&<div className="youtube-card-grid youtube-skeleton-grid" role="status" aria-label="Loading videos"><span className="youtube-sr-only">Loading videos…</span>{[1,2,3].map(index=><div key={index} aria-hidden="true" className="youtube-skeleton-card"><span/><div><i/><i/></div></div>)}</div>}
        {shortMode&&<small>Scroll to explore short-duration videos. Tap to watch; not every short video is a YouTube Short.</small>}
        <div className="youtube-card-grid">{cards.map((item, index) => <article key={item.id}>
          <button type="button" className="youtube-card-watch" aria-label={"Watch " + item.title + " (result " + (index + 1) + ")"} disabled={busy || !status.available} onClick={() => void request("lookup", item.id)}>
            <span className="youtube-thumbnail">{item.thumbnail ? <Image src={item.thumbnail} alt="" width={320} height={180} loading="lazy" unoptimized /> : <PlaySquare aria-hidden="true" size={38} />}</span>
            <span className="youtube-card-copy"><strong>{item.title}</strong><small>{item.channel}{item.publishedAt?" · "+new Date(item.publishedAt).toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"}):""} <span className="youtube-card-attribution"><Image src="/youtube-icon-red-20.svg" alt="YouTube" width={16} height={11} unoptimized /></span></small></span>
          </button>

        </article>)}</div>
      </section>
      <details className="youtube-privacy"><summary>YouTube privacy and terms</summary><p>Pod requests recent relevant public videos for Indian learners across study, habits and interviews. When you submit Search or Watch, Pod sends only the search words or video ID to the YouTube Data API. While you type, Pod requests at most two searches per minute for real matching video suggestions after a short pause. These are YouTube search results, not the private YouTube autocomplete service. Video thumbnails come from YouTube. Results are kept in memory temporarily. Your current tab remembers up to 30 video positions so reopening resumes near the previous position; they are not saved to your learning library, account or downloads. Pod does not collect your YouTube credentials. The official player receives your browser referrer and may collect playback and device data. By using this feature you agree to YouTube&apos;s terms. Pod audio and downloads stay separate.</p><p><a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener">YouTube Terms of Service</a> · <a href="https://policies.google.com/privacy" target="_blank" rel="noopener">Google Privacy Policy</a>{status.contact && <> · <a href={"mailto:" + status.contact}>Privacy contact</a></>}</p></details>
    </>)}
    {status.visible && (selected && <dialog ref={playerDialog} className="youtube-now-playing" aria-label="YouTube Now Playing" data-short={shortMode} onCancel={event => { event.preventDefault(); closePlayer(); }}>
        <header className="youtube-now-header"><button className="youtube-icon-button" aria-label="Close player" title="Back to videos" onClick={closePlayer}><ChevronDown size={24} /></button><strong>Now Playing</strong><button className="youtube-icon-button" aria-label="Video options" aria-expanded={playerMenu} onClick={() => setPlayerMenu(value => !value)}><MoreHorizontal size={24}/></button></header>
        {playerMenu && <div className="youtube-player-menu"><a href={youtubeWatchUrl(selected.id)!} target="_blank" rel="noopener"><ExternalLink size={18}/> Open on YouTube</a><small>Quality and captions: use the video&apos;s settings. Picture-in-picture is available only when the browser and YouTube expose it.</small></div>}
        <div className="youtube-now-body" ref={shortBody} onScroll={scrollShort}>
          {shortMode&&previousShort&&<button type="button" className="youtube-short-preview" aria-label={"Previous short "+previousShort.title} onClick={()=>adjacent(-1)}>{previousShort.thumbnail&&<Image src={previousShort.thumbnail} alt="" width={320} height={180} unoptimized />}<strong>{previousShort.title}</strong><small>Previous video</small></button>}
          <div className={shortMode?"youtube-short-current":"youtube-video-current"} ref={shortCurrent}>
          {selected.approved && <div ref={frameBox} className="youtube-frame-box">{frame ? <OfficialYoutubePlayer key={selected.id} id={selected.id} title={selected.title} resumeSeconds={selected.resumeSeconds} playWhenVisible={selected.playWhenVisible} remote={remote} canPrevious={selectedIndex > 0} canNext={selectedIndex >= 0 && selectedIndex < cards.length - 1} onAdjacent={adjacent} /> : <div className="youtube-player-placeholder"><p>Video paused or player area unavailable.</p><button onClick={() => void request("lookup", selected.id)} disabled={busy}>Check and watch again</button></div>}</div>}
          {!selected.approved && <div className="youtube-unavailable"><h2>{selected.title}</h2><p>Embedded playback is unavailable for this video.</p><a href={youtubeWatchUrl(selected.id)!} target="_blank" rel="noopener">Open on YouTube</a></div>}
          {shortMode&&nextShort&&<small className="youtube-short-swipe">Swipe up for the next short</small>}
          </div>
          {shortMode&&nextShort&&<button type="button" className="youtube-short-preview" aria-label={"Next short "+nextShort.title} onClick={()=>adjacent(1)}>{nextShort.thumbnail&&<Image src={nextShort.thumbnail} alt="" width={320} height={180} unoptimized />}<strong>{nextShort.title}</strong><small>Next video</small></button>}
        </div>
      </dialog>)}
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



