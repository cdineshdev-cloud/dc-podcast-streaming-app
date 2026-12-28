"use client";
import "./pod-listener.css";
import "./youtube-tab.css";
import Image from "next/image";
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type Ref } from "react";
import { ArrowLeft, Bookmark, Cloud, Download, HardDrive, Headphones, Home, Library, Plus, Search, PlaySquare, Link2, X, ChevronDown, ChevronRight, ChevronUp, ExternalLink, MoreHorizontal } from "lucide-react";
import { ThemePicker } from "./theme-picker";
import { parseYoutubeVideo, hasHindiSearchIntent, youtubeVideoId, youtubeWatchUrl, youtubeThumbnail, PODCAST_DISCOVERY_QUERY, PODCAST_TOPICS, FOR_YOU_MORE_QUERIES, CATEGORY_MORE_QUERIES, youtubeResumePosition, type YoutubeResult, type YoutubeAvailability } from "@/lib/youtube-link";
import { useYoutubeAvailability } from "./youtube-availability";
import { OfficialYoutubePlayer } from "./official-youtube-player";
import { CopyLink, useMinimizeSwipe } from "@/components/player/watch-ui";
import { subscribePodAudioIntent } from "@/lib/media-focus";
import { setVideoPanelActive } from "@/lib/youtube-remote"; import { subscribeLocalSaved, getLocalSavedSnapshot, getEmptySavedSnapshot, toggleLocalSavedYoutube, addLocalSavedYoutubeLink, exportSavedYoutubePdf } from "@/lib/saved-youtube-client";

const YT_PIP_MARGIN = 12, YT_PIP_DEFAULT_WIDTH = 224, YT_PIP_MIN_WIDTH = 204, YT_PIP_MAX_WIDTH = 380, YT_PIP_PRESETS = [224, 264, 328] as const; const navigation = [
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
function readResults(data: unknown, limit=48): YoutubeResult[] {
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
  }).slice(0, limit);
}
// Tab-memory only: do not lead two successive feed openings with the same
// card if another verified candidate exists. No history or persistent storage.
const seenFeaturedKey = "pod:youtube-seen-featured:v1";
let lastFeaturedFirst: string | undefined;
function nextFeaturedOrder(items: YoutubeResult[]): YoutubeResult[] {
  let seen: string[] = [];
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(seenFeaturedKey) ?? "[]");
    if (Array.isArray(stored)) seen = stored.filter((id): id is string => typeof id === "string" && youtubeVideoId.test(id));
  } catch { /* session storage may be disabled */ }
  const seenSet = new Set(seen);
  const next = [...items.filter(item => !seenSet.has(item.id)), ...items.filter(item => seenSet.has(item.id))];
  if (next.length > 1 && next[0].id === lastFeaturedFirst) [next[0], next[1]] = [next[1], next[0]];
  lastFeaturedFirst = next[0]?.id;
  try {
    const topIds = next.slice(0, 6).map(item => item.id);
    const nextSeen = [...seen.filter(id => !topIds.includes(id)), ...topIds].slice(-24);
    sessionStorage.setItem(seenFeaturedKey, JSON.stringify(nextSeen));
  } catch { /* session storage may be disabled */ }
  return next;
}
export type YoutubeSelection = { id: string; title: string };
export type YoutubePanelController = { open: (id: string, autoplay?:boolean, catalogQueue?: YoutubeResult[]) => void; back: () => void };
export function YoutubePanel({ onBack, onVisibilityChange, remote = false, availability, showDiscovery = true, videoOwned = false, controllerRef, onVideoIntent, onVideoSelected, onVideoUnavailable, onDockChange, onPresentationChange, showSaved = false, savedVisible = false, cloudSaved, isAdmin = false, onCloudSavedChange }: {
  onBack?: () => void; onVisibilityChange?: (visible: boolean) => void; remote?: boolean; availability?: YoutubeAvailability; showDiscovery?: boolean;
  videoOwned?: boolean; controllerRef?: Ref<YoutubePanelController>; onVideoIntent?: () => void;
  onVideoSelected?: (video: YoutubeSelection) => void; onVideoUnavailable?: () => void; onDockChange?: (docked: boolean) => void; onPresentationChange?: (open:boolean)=>void; showSaved?: boolean; savedVisible?: boolean; cloudSaved?: YoutubeResult[]; isAdmin?: boolean; onCloudSavedChange?: (items: YoutubeResult[]) => void;
} = {}) {
  const [query, setQuery] = useState(""), [link, setLink] = useState(""), [results, setResults] = useState<YoutubeResult[]>([]), [selected, setSelected] = useState<{ id: string; title: string; approved: boolean; temporaryError?:boolean; resumeSeconds: number; playWhenVisible?: boolean } | null>(null), [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const [visible, setVisible] = useState(true); const localSaved = useSyncExternalStore(subscribeLocalSaved, getLocalSavedSnapshot, getEmptySavedSnapshot); const localSavedIds = new Set(localSaved.map(item => item.id)); const cloudSavedIds = new Set((cloudSaved ?? []).map(item => item.id)); const [saveMenuId, setSaveMenuId] = useState<string | null>(null); const [savedLink, setSavedLink] = useState(""); const [savedTitle, setSavedTitle] = useState(""); const [savedBusy, setSavedBusy] = useState(false); const [savedNotice, setSavedNotice] = useState("");
  const [feed, setFeed] = useState<YoutubeResult[]>([]), [feedError, setFeedError] = useState("");
  const [hindiResults,setHindiResults]=useState(false);
  const [feedBusy, setFeedBusy] = useState(false), [searched, setSearched] = useState(false), [shortMode,setShortMode]=useState(false), [feedLoaded,setFeedLoaded]=useState(false), [visibleLimit,setVisibleLimit]=useState(12); const [activeTopic,setActiveTopic]=useState<string|null>(null); const [loadingMore,setLoadingMore]=useState(false); const moreCursor=useRef(0);
  const [suggesting, setSuggesting] = useState(false), [linkOpen, setLinkOpen] = useState(false), [playerMenu, setPlayerMenu] = useState(false);
  const feedPending = useRef<AbortController | null>(null);
  const suggestionPending = useRef<AbortController | null>(null);
  const suggestionTimes = useRef<number[]>([]);
  const [actualSuggestions, setActualSuggestions] = useState<{query:string;short:boolean;results:YoutubeResult[]} | null>(null);
  const [suggestionBusy, setSuggestionBusy] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const playerDialog = useRef<HTMLDialogElement>(null);
  const dialogMode=useRef<"modal"|"dock"|null>(null);
  const [minimized,setMinimized]=useState(false); const [pipWidth,setPipWidth]=useState<number>(YT_PIP_DEFAULT_WIDTH); const [pipOffset,setPipOffset]=useState({x:0,y:0}); const [pipDragging,setPipDragging]=useState(false); const [pipResizing,setPipResizing]=useState(false); const pipDragRef=useRef<{pointerId:number;startX:number;startY:number;baseX:number;baseY:number}|null>(null); const pipResizeRef=useRef<{pointerId:number;startX:number;startWidth:number;moved:boolean}|null>(null); const clampPipOffset=useCallback((nextX:number,nextY:number)=>{const el=playerDialog.current;if(!el||typeof window==="undefined")return{x:nextX,y:nextY};const r=el.getBoundingClientRect();const baseLeft=r.left-pipOffset.x;const baseTop=r.top-pipOffset.y;const maxX=window.innerWidth-YT_PIP_MARGIN-r.width-baseLeft;const minX=YT_PIP_MARGIN-baseLeft;const maxY=window.innerHeight-YT_PIP_MARGIN-r.height-baseTop;const minY=YT_PIP_MARGIN-baseTop;return{x:Math.min(Math.max(nextX,minX),maxX),y:Math.min(Math.max(nextY,minY),maxY)};},[pipOffset.x,pipOffset.y]); useEffect(()=>{if(!minimized)return;const onResize=()=>{setPipWidth(w=>Math.min(Math.max(w,YT_PIP_MIN_WIDTH),Math.max(YT_PIP_MIN_WIDTH,Math.min(YT_PIP_MAX_WIDTH,window.innerWidth-YT_PIP_MARGIN*2))));setPipOffset(prev=>clampPipOffset(prev.x,prev.y));};window.addEventListener("resize",onResize);return()=>window.removeEventListener("resize",onResize);},[minimized,clampPipOffset]); const startPipDrag=(e:ReactPointerEvent<HTMLDivElement>)=>{if((e.target as HTMLElement).closest("button"))return;e.currentTarget.setPointerCapture(e.pointerId);pipDragRef.current={pointerId:e.pointerId,startX:e.clientX,startY:e.clientY,baseX:pipOffset.x,baseY:pipOffset.y};setPipDragging(true);}; const movePipDrag=(e:ReactPointerEvent<HTMLDivElement>)=>{const d=pipDragRef.current;if(!d||d.pointerId!==e.pointerId)return;setPipOffset(clampPipOffset(d.baseX+(e.clientX-d.startX),d.baseY+(e.clientY-d.startY)));}; const endPipDrag=(e:ReactPointerEvent<HTMLDivElement>)=>{const d=pipDragRef.current;if(!d||d.pointerId!==e.pointerId)return;pipDragRef.current=null;setPipDragging(false);}; const startPipResize=(e:ReactPointerEvent<HTMLButtonElement>)=>{e.stopPropagation();e.currentTarget.setPointerCapture(e.pointerId);pipResizeRef.current={pointerId:e.pointerId,startX:e.clientX,startWidth:pipWidth,moved:false};setPipResizing(true);}; const movePipResize=(e:ReactPointerEvent<HTMLButtonElement>)=>{const s=pipResizeRef.current;if(!s||s.pointerId!==e.pointerId)return;const dx=s.startX-e.clientX;if(Math.abs(dx)>5)s.moved=true;const maxW=Math.max(YT_PIP_MIN_WIDTH,Math.min(YT_PIP_MAX_WIDTH,window.innerWidth-YT_PIP_MARGIN*2));setPipWidth(Math.min(Math.max(s.startWidth+dx,YT_PIP_MIN_WIDTH),maxW));}; const endPipResize=(e:ReactPointerEvent<HTMLButtonElement>)=>{const s=pipResizeRef.current;if(!s||s.pointerId!==e.pointerId)return;pipResizeRef.current=null;setPipResizing(false);if(!s.moved){const maxW=Math.max(YT_PIP_MIN_WIDTH,Math.min(YT_PIP_MAX_WIDTH,window.innerWidth-YT_PIP_MARGIN*2));const idx=YT_PIP_PRESETS.findIndex(p=>Math.abs(p-s.startWidth)<16);const next=YT_PIP_PRESETS[(idx+1)%YT_PIP_PRESETS.length];setPipWidth(Math.min(Math.max(next,YT_PIP_MIN_WIDTH),maxW));}};
  const [catalogQueue,setCatalogQueue]=useState<YoutubeResult[]|null>(null);
  const shortBody = useRef<HTMLDivElement>(null), shortCurrent = useRef<HTMLDivElement>(null);
  const shortTransition = useRef(false);
  const linkTrigger = useRef<HTMLButtonElement>(null);
  const pending = useRef<AbortController | null>(null);
  const frameBox = useRef<HTMLDivElement>(null);
  const selectedRef = useRef(selected);
  const playbackIntent = useRef(false);
  const resumeVisible = useRef<{id:string;play:boolean}|null>(null);
  const restoreRequest = useRef<(id:string,play:boolean,docked:boolean)=>void>(()=>{});
  useEffect(()=>{selectedRef.current=selected;},[selected]);
  useEffect(() => { if(remote&&videoOwned){setVideoPanelActive(true);return ()=>setVideoPanelActive(false);} },[remote,videoOwned]);
  const [largeEnough, setLargeEnough] = useState(false), [inView, setInView] = useState(false);
  const [activeAllowed, setActiveAllowed] = useState(false);
  const stopVideo = useCallback(() => {
    pending.current?.abort();
    feedPending.current?.abort();
    suggestionPending.current?.abort();
    setActiveAllowed(false);
  }, []);
  const disableVideo = useCallback(() => { resumeVisible.current=null;stopVideo(); setSelected(null); setMinimized(false); onVideoUnavailable?.(); }, [stopVideo,onVideoUnavailable]);
  useEffect(() => subscribePodAudioIntent(() => {
    resumeVisible.current=null;pending.current?.abort(); setActiveAllowed(false); setSelected(null); setMinimized(false); setPlayerMenu(false); setBusy(false);onPresentationChange?.(false);
  }), [onPresentationChange]);
  const supplied = availability !== undefined;
  const ownStatus = useYoutubeAvailability(!supplied, 0, disableVideo);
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
    setFeedBusy(true); setFeedError(""); setVisibleLimit(12);
    try {
      const data = await youtubeRequest({ action: "recommendations", query: PODCAST_DISCOVERY_QUERY }, controller.signal);
      if (!controller.signal.aborted && document.visibilityState === "visible") setFeed(nextFeaturedOrder(readResults(data)));
    } catch {
      if (feedPending.current === controller && document.visibilityState === "visible") setFeedError("Recommendations are unavailable. Try again.");
    } finally {
      window.clearTimeout(timer);
      if (feedPending.current === controller) { feedPending.current = null; setFeedBusy(false); setFeedLoaded(true); }
    }
  }, []);
  useEffect(() => {
    if (!visible || !showDiscovery || !status.visible || !status.available) return;
    // Fresh ordering per visible discovery opening; the server caches the
    // verified candidate pool, so no extra provider quota is needed.
    const task = window.setTimeout(() => { if (document.visibilityState === "visible") void loadFeed(); }, 0);
    return () => { window.clearTimeout(task); feedPending.current?.abort(); };
  }, [visible,showDiscovery,status.visible, status.available, loadFeed]);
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
      const timeout=window.setTimeout(()=>controller.abort(),18000);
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
    const leave = () => {
      const current=selectedRef.current;
      if(current?.approved)resumeVisible.current={id:current.id,play:playbackIntent.current};
      setVisible(false);stopVideo();
    };
    const check = () => { if(document.visibilityState==="visible")setVisible(true);else leave(); };
    document.addEventListener("visibilitychange", check);window.addEventListener("pagehide", leave);window.addEventListener("pageshow",check);
    return () => {pending.current?.abort();document.removeEventListener("visibilitychange",check);window.removeEventListener("pagehide",leave);window.removeEventListener("pageshow",check);};
  }, [stopVideo]);
  useEffect(()=>{
    // Every approved visible player that was suspended is revalidated when
    // the viewport returns. This includes Back, foreground, and rotation.
    // The official iframe supplies the Play UI; no separate Resume screen.
    if(!visible||!status.available||!selected?.approved||activeAllowed||busy||!largeEnough||!inView)return;
    const saved=resumeVisible.current;
    const resume=saved?.id===selected.id?saved:{id:selected.id,play:playbackIntent.current};
    const timer=window.setTimeout(()=>{
      if(document.visibilityState!=="visible"||selectedRef.current?.id!==resume.id)return;
      resumeVisible.current=null;restoreRequest.current(resume.id,resume.play,minimized);
    },0);
    return()=>window.clearTimeout(timer);
  },[visible,status.available,selected?.id,selected?.approved,activeAllowed,busy,largeEnough,inView,minimized]);
  useLayoutEffect(() => {
    if (!selected || !(status.visible || savedVisible) || !playerDialog.current) return;
    const dialog = playerDialog.current;
    const target=minimized?"dock":"modal";
    if(dialog.open&&dialogMode.current!==target){
      if(typeof dialog.close==="function")dialog.close();
      else dialog.removeAttribute("open");
    }
    if (!dialog.open) {
      if(target==="dock"&&typeof dialog.show==="function")dialog.show();
      else if(target==="modal"&&typeof dialog.showModal==="function")dialog.showModal();
      else dialog.setAttribute("open","");
    }
    dialogMode.current=target;
  }, [selected,status.visible,minimized,savedVisible]);
  useEffect(()=>{onDockChange?.(!!(minimized&&selected?.approved&&status.visible));return()=>onDockChange?.(false);},[minimized,selected?.approved,status.visible,onDockChange]);
  const closePlayer = () => {
    // X is a dismissal, never a second visual player. The normal
    // minimise path is separate and preserves the visible iframe.
    resumeVisible.current=null;pending.current?.abort();
    pending.current=null;setBusy(false);
    onVideoUnavailable?.();
    onPresentationChange?.(false);
    if (playerDialog.current?.open && typeof playerDialog.current.close === "function") playerDialog.current.close();
    dialogMode.current=null;setSelected(null);setMinimized(false); setPlayerMenu(false); setActiveAllowed(false); setInView(false); setLargeEnough(false);
  };
  const minimizePlayer=()=>{ if(!shortMode&&selected?.approved){setPlayerMenu(false);setMinimized(true);onPresentationChange?.(false);}else closePlayer(); };
  useEffect(() => {
    if (!frameBox.current || !selected?.approved) return;
    const box = frameBox.current;
    const isFullscreen=()=>!!document.fullscreenElement&&box.contains(document.fullscreenElement);
    const size = () => {
      if(isFullscreen()){setLargeEnough(true);return;}
      const r=box.getBoundingClientRect(),large=r.width>=200&&r.height>=200;
      setLargeEnough(large);
      if(!large){
        const current=selectedRef.current;
        if(current?.approved)resumeVisible.current={id:current.id,play:playbackIntent.current};
        setActiveAllowed(false);
      }
    };
    const observer = new ResizeObserver(size); observer.observe(box); size();
    const intersection = new IntersectionObserver(([entry]) => {
      // The watch-column includes the full list; its area need not fit on screen.
      // The official iframe separately enforces its actual visibility before playing.
      const show = isFullscreen() || entry.isIntersecting;
      if (show) setInView(true);
    }, { threshold: [0] });
    intersection.observe(box);
    // The modal owns scroll position; the actual iframe pauses when scrolled out of view.
    return () => { observer.disconnect(); intersection.disconnect(); };

  }, [selected]);
  async function request(action: "search" | "shorts" | "searchHindi" | "lookup", value: string, playWhenVisible=false, keepDock=false, restoring=false) {
    if (!restoring && action === "lookup" && selected?.id === value && activeAllowed && inView) {setMinimized(false);onPresentationChange?.(true);return;}
    if (!restoring)resumeVisible.current=null;
    if (action === "lookup") { playbackIntent.current=playWhenVisible;if(!restoring){if(!keepDock)setMinimized(false);setSuggesting(false);onVideoIntent?.();} }
    pending.current?.abort();
    const controller = new AbortController(); pending.current = controller;
    let timedOut = false;
    const timeout = window.setTimeout(() => { timedOut = true; controller.abort(); }, action==="lookup" ? 12_000 : 20_000);
    if (action !== "lookup") { setCatalogQueue(null); setVisibleLimit(12); setSearched(true); setShortMode(action==="shorts"); setHindiResults(action==="searchHindi"); setResults([]); setSuggesting(false); }
    setBusy(true); setMessage(""); setActiveAllowed(false); setInView(false); setLargeEnough(false);
    if (!(action === "lookup" && (shortMode||keepDock||restoring) && selected)) setSelected(null);
    try {
      const data = await youtubeRequest(action !== "lookup" ? { action, query: value } : { action, id: value }, controller.signal);
      if (controller.signal.aborted || document.visibilityState !== "visible") return;
      if (action !== "lookup") {
        const found = readResults(data);
        setResults(found);
        if (!found.length) setMessage(action==="searchHindi"?"No videos with English, Tamil or Hindi audio metadata were found. Try another search.":"No videos with English or Tamil audio metadata were found. Try another topic.");
      } else {
        setSelected({ id: value, title: typeof data.title === "string" ? data.title : "YouTube video", approved: data.id === value && data.approved === true, resumeSeconds: youtubeResumePosition(value), playWhenVisible });
        setActiveAllowed(data.id === value && data.approved === true);
        if(!keepDock&&!restoring)onPresentationChange?.(true);
        if (data.id === value && data.approved === true) onVideoSelected?.({id:value,title:typeof data.title === "string"?data.title:"YouTube video"});
      }
    } catch (error) {
      if (!controller.signal.aborted || (timedOut && pending.current === controller && document.visibilityState === "visible")) {
        if (action === "lookup") {setSelected({ id: value, title: "YouTube video", approved: false, temporaryError:true, resumeSeconds: youtubeResumePosition(value) });if(!restoring)onPresentationChange?.(true);}
        setMessage(timedOut ? "YouTube request timed out. Try again or open a video on YouTube." : error instanceof Error ? error.message : "YouTube is unavailable.");
      }
    } finally {
      window.clearTimeout(timeout);
      if (pending.current === controller) { pending.current = null; setBusy(false); }
    }
  }
  useEffect(()=>{restoreRequest.current=(id,play,docked)=>{void request("lookup",id,play,docked,true);};});
  useImperativeHandle(controllerRef, () => ({ open(id,autoplay=false,queue) { if(status.available){ if(queue) {setCatalogQueue(queue);setShortMode(false);} void request("lookup", id, autoplay); } }, back(){minimizePlayer();} }));
  const parsedLink = parseYoutubeVideo(link);
  const frame = Boolean(status.visible && status.available && visible && activeAllowed && selected?.approved && largeEnough && inView);
  const swipe = useMinimizeSwipe(minimizePlayer, !minimized && !shortMode);
  const allCards = searched ? results : feed;
  const cards=allCards.slice(0,visibleLimit); async function handleShowMore() { if (allCards.length > cards.length) { setVisibleLimit(current => current + 12); return; } if (loadingMore || busy || !status.available) return; const pool = searched ? (activeTopic && CATEGORY_MORE_QUERIES[activeTopic] ? CATEGORY_MORE_QUERIES[activeTopic] : [`${query.trim()} podcast`, `${query.trim()} interview`, `${query.trim()} Tamil`, `${query.trim()} English`]) : FOR_YOU_MORE_QUERIES; const nextQuery = pool[moreCursor.current++ % pool.length]; const controller = new AbortController(); const timeout = window.setTimeout(() => controller.abort(), 20_000); setLoadingMore(true); try { const data = await youtubeRequest({ action: shortMode ? "shorts" : "search", query: nextQuery }, controller.signal); if (controller.signal.aborted || document.visibilityState !== "visible") return; const incoming = readResults(data); const existing = new Set((searched ? results : feed).map(item => item.id)); const unique = incoming.filter(item => !existing.has(item.id)); if (searched) setResults(current => [...current, ...unique]); else setFeed(current => [...current, ...unique]); setVisibleLimit(current => current + 12); } catch { /* keep existing results on transient error */ } finally { window.clearTimeout(timeout); setLoadingMore(false); } }
  const playbackCards = catalogQueue ?? allCards;
  const selectedIndex = selected ? playbackCards.findIndex(item => item.id === selected.id) : -1;
  const upNext = selectedIndex >= 0 ? playbackCards.slice(selectedIndex + 1) : playbackCards.filter(item => item.id !== selected?.id);
  const adjacent = (step: number) => { const item = playbackCards[selectedIndex + step]; if (selectedIndex >= 0 && item && !busy && status.available) void request("lookup", item.id, true, minimized); };
  const watchRecommendations = !minimized && !shortMode ? <section className="youtube-up-next" aria-label="Up next">
    <h3>Up Next</h3>
    {!upNext.length && <p>No more videos in this list.</p>}
    {upNext.map(item=><button key={item.id} type="button" aria-label={"Play next "+item.title} disabled={busy||!status.available} onClick={()=>void request("lookup",item.id,true)}>
      <span className="youtube-up-next-thumb">{item.thumbnail?<Image src={item.thumbnail} alt="" width={480} height={270} unoptimized loading="lazy"/>:<PlaySquare size={30} aria-hidden="true"/>}</span>
      <span className="youtube-up-next-copy"><strong>{item.title}</strong><small>{item.channel}{item.publishedAt?" · "+new Date(item.publishedAt).toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"}):""}</small></span>
    </button>)}
  </section> : null;
  const previousShort = selectedIndex > 0 ? playbackCards[selectedIndex-1] : undefined;
  const nextShort = selectedIndex >= 0 ? playbackCards[selectedIndex+1] : undefined;
  useEffect(() => {
    if(minimized||!shortMode||!selected?.id)return;
    shortTransition.current=true;
    const task=window.requestAnimationFrame(()=>{
      const body=shortBody.current,current=shortCurrent.current;
      if(body&&current)body.scrollTop=current.offsetTop;
      shortTransition.current=false;
    });
    return()=>window.cancelAnimationFrame(task);
  },[shortMode,selected?.id,minimized]);
  const scrollShort=(event:React.UIEvent<HTMLDivElement>)=>{
    if(minimized||!shortMode||busy||shortTransition.current||!shortCurrent.current)return;
    const body=event.currentTarget,delta=body.scrollTop-shortCurrent.current.offsetTop;
    if(Math.abs(delta)<body.clientHeight*.6)return;
    const step=delta>0?1:-1;
    if((step===1&&!nextShort)||(step===-1&&!previousShort))return;
    shortTransition.current=true;const next=step===1?nextShort:previousShort;if(next)void request("lookup",next.id,true);
  };
  const back = onBack ?? (() => navigate("/"));
  const trimmed = query.trim();
  const matchedSuggestions = actualSuggestions?.query === trimmed && actualSuggestions.short===shortMode ? actualSuggestions.results : [];
  const priorMatches = [...(hindiResults?[]:results),...feed].filter(item=>trimmed&&item.title.toLocaleLowerCase().includes(trimmed.toLocaleLowerCase()));
  const videoSuggestions = [...new Map([...matchedSuggestions,...priorMatches].map(item=>[item.id,item])).values()].slice(0,5);
  const submitSearch = (value: string, explicit=true) => {
    const search = value.trim();
    if(!status.available||busy||search.length<2)return;
    setQuery(value);setSuggesting(false);
    if(explicit && hasHindiSearchIntent(search)){void request("searchHindi",search);return;}
    if(actualSuggestions?.query===search && actualSuggestions.short===shortMode && actualSuggestions.results.length){
      pending.current?.abort();setHindiResults(false);setResults(actualSuggestions.results);setVisibleLimit(12);setSearched(true);setMessage("");return;
    }
    void request(shortMode?"shorts":"search",search);
  };
  async function toggleCloudSave(item: YoutubeResult) { if (!isAdmin || savedBusy) return; setSavedBusy(true); setSavedNotice(""); try { const removing = cloudSavedIds.has(item.id); const res = await fetch("/api/admin/saved-youtube", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(removing ? { action: "remove", id: item.id } : { action: "add", id: item.id, url: youtubeWatchUrl(item.id), title: item.title, channel: item.channel, thumbnail: item.thumbnail, publishedAt: item.publishedAt }) }); const data = await res.json(); if (!res.ok) throw new Error(data?.error || "Could not update cloud saved list."); if (Array.isArray(data?.items)) onCloudSavedChange?.(data.items); setSaveMenuId(null); setSavedNotice(removing ? "Removed from cloud." : "Saved in cloud."); } catch (error) { setSavedNotice(error instanceof Error ? error.message : "Could not update cloud saved list."); } finally { setSavedBusy(false); } } async function addPersonalSavedLink(target: "local" | "cloud") { const parsed = parseYoutubeVideo(savedLink); if (!parsed) { setSavedNotice("Enter a valid YouTube link."); return; } if (target === "local") { if (savedBusy) return; setSavedBusy(true); setSavedNotice(""); try { let metaTitle = ""; let metaChannel = ""; try { const res = await fetch("/api/youtube/saved?meta=" + encodeURIComponent(savedLink.trim()), { cache: "no-store" }); if (res.ok) { const data = await res.json(); metaTitle = typeof data?.item?.title === "string" ? data.item.title : ""; metaChannel = typeof data?.item?.channel === "string" ? data.item.channel : ""; } } catch {} const finalTitle = savedTitle.trim() || metaTitle; const finalChannel = metaChannel || undefined; addLocalSavedYoutubeLink(savedLink, finalTitle, finalChannel); setSavedLink(""); setSavedTitle(""); setSavedNotice("Saved in browser."); } finally { setSavedBusy(false); } return; } if (!isAdmin || savedBusy) return; setSavedBusy(true); setSavedNotice(""); try { const res = await fetch("/api/admin/saved-youtube", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "add", url: savedLink, title: savedTitle.trim() || undefined }) }); const data = await res.json(); if (!res.ok) throw new Error(data?.error || "Could not save link in cloud."); if (Array.isArray(data?.items)) onCloudSavedChange?.(data.items); setSavedLink(""); setSavedTitle(""); setSavedNotice("Saved in cloud."); } catch (error) { setSavedNotice(error instanceof Error ? error.message : "Could not save link in cloud."); } finally { setSavedBusy(false); } } function openSavedVideo(item: YoutubeResult, queue: YoutubeResult[]) { setShortMode(false); setMinimized(false); setCatalogQueue(queue); setSelected({ id: item.id, title: item.title, approved: true, resumeSeconds: youtubeResumePosition(item.id), playWhenVisible: true }); onVideoIntent?.(); onVideoSelected?.(item); onPresentationChange?.(true); } function renderSaveControl(item: YoutubeResult) { const saved = localSavedIds.has(item.id) || (isAdmin && cloudSavedIds.has(item.id)); return <><button type="button" className={"youtube-save-btn" + (saved ? " is-saved" : "")} aria-label={isAdmin ? "Save options" : localSavedIds.has(item.id) ? "Remove from saved" : "Save video"} title={isAdmin ? "Save in browser or cloud" : localSavedIds.has(item.id) ? "Unsave" : "Save"} onClick={e => { e.stopPropagation(); if (isAdmin) { setSaveMenuId(prev => prev === item.id ? null : item.id); } else { toggleLocalSavedYoutube(item); } }}><Bookmark size={16} fill={saved ? "currentColor" : "none"} /></button>{isAdmin && saveMenuId === item.id && <div className="youtube-save-menu" role="menu" onClick={e => e.stopPropagation()}><button type="button" onClick={() => { toggleLocalSavedYoutube(item); setSaveMenuId(null); }}><HardDrive size={14} /> {localSavedIds.has(item.id) ? "Remove from browser" : "Save in browser"}</button><button type="button" disabled={savedBusy} onClick={() => void toggleCloudSave(item)}><Cloud size={14} /> {cloudSavedIds.has(item.id) ? "Remove from cloud" : "Save in cloud"}</button></div>}</>; } return <section className={"content-section youtube-panel"+(!showDiscovery?" youtube-panel-hidden":"")}>
    {showDiscovery&&<h1 className="sr-only">YouTube</h1>}
    {showDiscovery && (!status.visible || status.connectionError ? <><p role="status">{status.checking?"Connecting to YouTube…":status.connectionError?"Something went wrong. Check your connection and retry.":"Admin has turned off YouTube."}</p>{status.connectionError&&<button className="playlist-back" disabled={status.checking} onClick={()=>status.refresh?.()}>Retry</button>}<button className="playlist-back" onClick={back}><ArrowLeft /> Back to Pod</button></> : <>
      <div className="youtube-discovery-header">
        <div className="youtube-search-area" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setSuggesting(false); }}>
          <form className="youtube-form youtube-search-form" onSubmit={event => { event.preventDefault(); submitSearch(query); }}>
            <label className="youtube-sr-only" htmlFor="youtube-search">Search YouTube</label>
            <div><input id="youtube-search" maxLength={100} value={query} onFocus={() => setSuggesting(true)} onChange={e => { setQuery(e.target.value); setActualSuggestions(null); setSuggestionBusy(false); setSuggesting(true); }} onKeyDown={e => { if (e.key === "Escape") setSuggesting(false); else if(e.key==="Enter"&&!e.nativeEvent.isComposing&&query.trim().length>=2&&!busy){e.preventDefault();submitSearch(query.trim());} }} disabled={!status.available} placeholder="Search YouTube" autoComplete="off" />
              {query && <button type="button" className="youtube-icon-button" aria-label="Clear search" disabled={busy} onClick={() => { setQuery(""); setSearched(false); setVisibleLimit(12); setShortMode(false); setSuggesting(false); }}><X size={19} /></button>}
              <button type="submit" className="youtube-icon-button" aria-label="Search" disabled={!status.available || busy || trimmed.length < 2}><Search size={21} /></button></div>
          </form>
          {suggesting && status.available && <div className="youtube-suggestions" aria-label="Search suggestions">
            {trimmed.length>=2 && <button type="button" onClick={()=>submitSearch(trimmed)} disabled={busy}><Search size={17} aria-hidden="true"/><span>Search “{trimmed}”</span></button>}
            {trimmed ? <form className="youtube-suggestion-videos" onSubmit={event=>{event.preventDefault();const button=(event.nativeEvent as SubmitEvent).submitter;if(button instanceof HTMLButtonElement && youtubeVideoId.test(button.value)){setCatalogQueue(null);void request("lookup",button.value,true);}}}>{videoSuggestions.map(item=><button key={item.id} type="submit" value={item.id} disabled={busy} aria-label={"Watch suggestion "+item.title}>{item.thumbnail?<Image className="youtube-suggestion-thumbnail" src={item.thumbnail} width={48} height={27} alt="" unoptimized/>:<PlaySquare size={17} aria-hidden="true"/>}<span>{item.title}<small>{item.channel}</small></span></button>)}</form> : PODCAST_TOPICS.slice(0,5).map(topic=><button key={topic.label} type="button" disabled={busy} onClick={()=>submitSearch(topic.query,false)}><Search size={17} aria-hidden="true"/>{topic.label}</button>)}
            {suggestionBusy && !videoSuggestions.length && <small role="status">Checking YouTube…</small>}
          </div>}
        </div>
        <button type="button" ref={linkTrigger} className="youtube-icon-button youtube-link-trigger" aria-label="Open video link" title="Open video link" onClick={() => setLinkOpen(true)}><Link2 size={22} aria-hidden="true" /></button>
      </div>

      {!status.available && <p role="status">{status.checking?"Connecting to YouTube…":"Something went wrong. YouTube is temporarily unavailable."}{!status.checking&&<button onClick={()=>status.refresh?.()}>Retry</button>}</p>}
      {linkOpen && <dialog className="youtube-link-dialog" ref={dialogRef} aria-labelledby="youtube-link-title" onCancel={event => { event.preventDefault(); closeLink(); }}>
        <div className="youtube-dialog-heading"><h2 id="youtube-link-title">Open video link</h2><button type="button" className="youtube-icon-button" aria-label="Close link dialog" onClick={closeLink}><X size={21} /></button></div>
        <form className="youtube-form" onSubmit={event => { event.preventDefault(); if (parsedLink && status.available && !busy) { closeLink(); setCatalogQueue(null); setShortMode(link.includes("/shorts/")); void request("lookup", parsedLink); } }}>
          <label htmlFor="youtube-link">YouTube or YouTube Music video link</label><input id="youtube-link" maxLength={512} value={link} onChange={e => setLink(e.target.value)} placeholder="Paste a watch link" />
          {link.trim() && !parsedLink && <small>Enter a valid YouTube video link.</small>}
          <div className="youtube-result-actions"><button type="button" onClick={closeLink}>Cancel</button><button disabled={!status.available || busy || !parsedLink}>Watch</button></div>
          {parsedLink && <a href={youtubeWatchUrl(parsedLink)!} target="_blank" rel="noopener">Open on YouTube</a>}
        </form>
      </dialog>}
      {busy && <p role="status">Checking YouTube…</p>}{message && <p role="status">{message}</p>}
      <div className="youtube-mode-switch" role="group" aria-label="Video categories">
        <button type="button" aria-pressed={!shortMode&&!searched} onClick={()=>{setSearched(false);setActiveTopic(null);moreCursor.current=0;setVisibleLimit(12);setShortMode(false);setQuery("");setSuggesting(false);setMessage("");if(status.available&&!feedBusy)void loadFeed();}}>For you</button>
        <button type="button" aria-pressed={shortMode} disabled={!status.available||busy} onClick={()=>{setQuery("");void request("shorts","Tamil Indian study habits podcast clips");}}><PlaySquare size={17}/> Shorts</button>
        <button type="button" aria-pressed={!shortMode&&searched} disabled={!status.available||busy} onClick={()=>{setQuery("");void request("search","Indian podcasts learning life habits");}}>Podcasts</button>
      </div>
      <div className="youtube-topics" aria-label="Explore topics">{PODCAST_TOPICS.map(topic => <button key={topic.label} type="button" aria-pressed={searched && activeTopic === topic.label} disabled={!status.available || busy} onClick={() => { setActiveTopic(topic.label); moreCursor.current = 0; submitSearch(topic.query,false); }}>{topic.label}</button>)}</div>
      <section aria-label={searched ? "YouTube search results" : "Podcast recommendations"} className={"youtube-results"+(shortMode?" youtube-shorts-results":"")}>
        <div className="youtube-results-heading"><h2>{shortMode ? "Short videos" : searched ? query.trim()?"Results for “"+query.trim()+"”":"Search results" : "Latest podcasts"}</h2>{searched && <button type="button" disabled={busy} onClick={() => { setSearched(false); setShortMode(false); setQuery(""); setSuggesting(false); setMessage(""); if(status.available&&!feedBusy)void loadFeed(); }}>See recommendations</button>}</div>
        {!searched && <>{feedError && <p role="status">{feedError} <button disabled={feedBusy || !status.available} onClick={() => void loadFeed()}>Retry</button></p>}{feedLoaded&&!feedBusy&&!feedError&&status.available&&!feed.length&&<p>No recommendations with English or Tamil audio metadata were found. <button onClick={()=>void loadFeed()}>Retry</button></p>}</>}
        {status.available&&((!searched&&(!feedLoaded||feedBusy)&&!feed.length)||(searched&&busy&&!results.length))&&<div className="youtube-card-grid youtube-skeleton-grid" role="status" aria-label="Loading videos"><span className="youtube-sr-only">Loading videos…</span>{[1,2,3].map(index=><div key={index} aria-hidden="true" className="youtube-skeleton-card"><span/><div><i/><i/></div></div>)}</div>}
        {shortMode&&<small className="youtube-shorts-note">Tap a video to watch and swipe to the next. Short-duration videos from YouTube.</small>}
        <div className="youtube-card-grid">{cards.map((item, index) => <article key={item.id}>
          <button type="button" className="youtube-card-watch" aria-label={"Watch " + item.title + " (result " + (index + 1) + ")"} disabled={busy || !status.available} onClick={() => {setCatalogQueue(allCards);void request("lookup", item.id,true);}}>
            <span className="youtube-thumbnail">{item.thumbnail ? <Image src={item.thumbnail} alt="" width={320} height={180} loading="lazy" unoptimized referrerPolicy="no-referrer" onError={e => { const img = e.currentTarget; if (!img.dataset.fallback) { img.dataset.fallback = "1"; img.src = `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`; } }} /> : <PlaySquare aria-hidden="true" size={38} />}</span>
            <span className="youtube-card-copy"><strong>{item.title}</strong><small>{item.channel}{item.publishedAt?" · "+new Date(item.publishedAt).toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"}):""} <span className="youtube-card-attribution"><Image src="/youtube-icon-red-20.svg" alt="YouTube" width={16} height={11} unoptimized /></span></small></span>
          </button>

        {renderSaveControl(item)}</article>)}</div>
        {cards.length > 0 && status.available && (allCards.length > cards.length || (!shortMode && !busy)) && <button className="youtube-show-more" type="button" disabled={loadingMore} onClick={() => void handleShowMore()}>{loadingMore ? "Loading more…" : <>Show more <span aria-hidden="true">↓</span></>}</button>}
      </section>
      <footer className="youtube-privacy-footer"><a href="/youtube/privacy" target={remote?"_blank":undefined} rel={remote?"noopener":undefined}>Privacy &amp; terms</a></footer>
    </>)}
    {showSaved && <section aria-label="Saved YouTube" className="youtube-results youtube-saved-panel"><div className="youtube-saved-toolbar"><h2>Saved YouTube</h2><button type="button" className="youtube-saved-pdf-btn" disabled={localSaved.length === 0} onClick={() => exportSavedYoutubePdf(localSaved)}><Download size={16} /> Download PDF</button></div><form className="youtube-saved-add-form" aria-label="Add YouTube link" onSubmit={e => { e.preventDefault(); void addPersonalSavedLink("local"); }}><input type="url" value={savedLink} onChange={e => setSavedLink(e.target.value)} placeholder="Paste YouTube link" aria-label="YouTube link" required /><input type="text" value={savedTitle} onChange={e => setSavedTitle(e.target.value)} placeholder="Title (optional)" aria-label="Optional title" /><div className="youtube-saved-form-actions"><button type="submit" disabled={savedBusy}><Plus size={15} /> Save in browser</button>{isAdmin && <button type="button" disabled={savedBusy} onClick={() => void addPersonalSavedLink("cloud")}><Cloud size={15} /> Save in cloud</button>}</div></form>{savedNotice && <p role="status" className="youtube-saved-notice">{savedNotice}</p>}{localSaved.length === 0 ? <p className="youtube-saved-empty">No saved videos yet. Tap the bookmark icon on any YouTube video or paste a link above.</p> : <div className="youtube-results">{localSaved.map((item, index) => <article key={item.id}><button type="button" className="youtube-card-watch" aria-label={"Watch " + item.title + " (saved " + (index + 1) + ")"} onClick={() => openSavedVideo(item, localSaved)}><span className="youtube-thumbnail">{item.thumbnail ? <Image src={item.thumbnail} alt="" width={320} height={180} loading="lazy" unoptimized referrerPolicy="no-referrer" onError={e => { const img = e.currentTarget; if (!img.dataset.fallback) { img.dataset.fallback = "1"; img.src = `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`; } }} /> : <PlaySquare aria-hidden="true" size={38} />}</span><span className="youtube-card-copy"><strong>{item.title}</strong><small>{item.channel}{item.publishedAt ? " · " + new Date(item.publishedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : ""} <span className="youtube-card-attribution"><Image src="/youtube-icon-red-20.svg" alt="YouTube" width={16} height={11} unoptimized /></span></small></span></button>{renderSaveControl(item)}</article>)}</div>}<details className="youtube-admin-saved-section"><summary className="youtube-admin-saved-summary"><span>Admin&apos;s saved ({(cloudSaved ?? []).length})</span><ChevronRight size={17} className="youtube-admin-saved-chevron" aria-hidden="true" /></summary>{(cloudSaved ?? []).length === 0 ? <p className="youtube-saved-empty">No videos saved by admin yet.</p> : <div className="youtube-results">{(cloudSaved ?? []).map((item, index) => <article key={item.id}><button type="button" className="youtube-card-watch" aria-label={"Watch " + item.title + " (admin saved " + (index + 1) + ")"} onClick={() => openSavedVideo(item, cloudSaved ?? [])}><span className="youtube-thumbnail">{item.thumbnail ? <Image src={item.thumbnail} alt="" width={320} height={180} loading="lazy" unoptimized referrerPolicy="no-referrer" onError={e => { const img = e.currentTarget; if (!img.dataset.fallback) { img.dataset.fallback = "1"; img.src = `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`; } }} /> : <PlaySquare aria-hidden="true" size={38} />}</span><span className="youtube-card-copy"><strong>{item.title}</strong><small>{item.channel}{item.publishedAt ? " · " + new Date(item.publishedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : ""} <span className="youtube-card-attribution"><Image src="/youtube-icon-red-20.svg" alt="YouTube" width={16} height={11} unoptimized /></span></small></span></button>{renderSaveControl(item)}</article>)}</div>}</details></section>}{(status.visible || savedVisible) && (selected && <dialog ref={playerDialog} className={`youtube-now-playing${minimized?" pod-mac-pip":""}${pipDragging?" is-dragging":""}${pipResizing?" is-resizing":""}`} style={minimized?{width:`${pipWidth}px`,transform:`translate3d(${pipOffset.x}px, ${pipOffset.y}px, 0)`}:undefined} data-pip-tier={pipWidth>=292?3:pipWidth>=236?2:1} aria-label={minimized?"Visible YouTube mini player":"YouTube Now Playing"} data-short={shortMode&&!minimized} data-minimized={minimized} data-frame={frame} aria-modal={!minimized} onKeyDown={event=>{if(!minimized&&shortMode&&(event.key==="ArrowDown"||event.key==="ArrowUp")&&!(event.target instanceof HTMLInputElement)){event.preventDefault();adjacent(event.key==="ArrowDown"?1:-1);}}} onCancel={event => { event.preventDefault(); if(!minimized)minimizePlayer(); }}>{minimized&&<div className="pod-mac-pip-topbar" onPointerDown={startPipDrag} onPointerMove={movePipDrag} onPointerUp={endPipDrag} onPointerCancel={endPipDrag}><button type="button" className="pod-mac-pip-resize" aria-label="Resize mini video player" title="Drag to resize or tap to cycle size" onPointerDown={startPipResize} onPointerMove={movePipResize} onPointerUp={endPipResize} onPointerCancel={endPipResize}><span aria-hidden="true"/></button><div className="pod-mac-pip-grip" aria-hidden="true"><span/></div></div>}
        <header className="youtube-now-header" {...swipe}>
          {minimized?<><strong>{selected.title}</strong><button className="youtube-icon-button" aria-label="Open Now Playing" title="Expand video" onClick={()=>{setMinimized(false);onPresentationChange?.(true);}}><ChevronUp size={22}/></button><button className="youtube-icon-button" aria-label="Close player" title="Close video" onClick={closePlayer}><X size={20}/></button></>:<>{!shortMode&&<button className="youtube-icon-button" aria-label="Minimize player" title="Keep visible while browsing" onClick={minimizePlayer}><ChevronDown size={24}/></button>}<strong>{shortMode?"Shorts":"Now Playing"}</strong><button className="youtube-icon-button" aria-label="Video options" aria-expanded={playerMenu} onClick={()=>setPlayerMenu(value=>!value)}><MoreHorizontal size={23}/></button><button className="youtube-icon-button" aria-label="Close player" title="Close video" onClick={closePlayer}><X size={21}/></button></>}
        </header>
        {!minimized&&playerMenu && <div className="youtube-player-menu"><a href={youtubeWatchUrl(selected.id)!} target="_blank" rel="noopener"><ExternalLink size={18}/> Open on YouTube</a>{(shortMode || !selected.approved) && youtubeWatchUrl(selected.id) && <CopyLink url={youtubeWatchUrl(selected.id)!}/>}<small>Quality and captions: use the video&apos;s settings. Picture-in-picture is available only when the browser and YouTube expose it.</small></div>}
        <div className="youtube-now-body" ref={shortBody} onScroll={scrollShort}>
          {!minimized&&shortMode&&previousShort&&<button type="button" className="youtube-short-preview" aria-label={"Previous short "+previousShort.title} onClick={()=>adjacent(-1)}>{previousShort.thumbnail&&<Image src={previousShort.thumbnail} alt="" width={320} height={180} unoptimized />}<strong>{previousShort.title}</strong><small>Previous video</small></button>}
          <div className={shortMode&&!minimized?"youtube-short-current":"youtube-video-current"} ref={shortCurrent}>
          {selected.approved && <div ref={frameBox} className="youtube-frame-box">{frame ? <OfficialYoutubePlayer key={selected.id} id={selected.id} title={selected.title} short={shortMode} channel={playbackCards[selectedIndex]?.channel} publishedAt={playbackCards[selectedIndex]?.publishedAt} resumeSeconds={selected.resumeSeconds} playWhenVisible={selected.playWhenVisible} remote={remote} canPrevious={selectedIndex > 0} canNext={selectedIndex >= 0 && selectedIndex < playbackCards.length - 1} dockWidth={pipWidth} onAdjacent={adjacent} onPlaybackIntent={playing=>{playbackIntent.current=playing;}} onExpand={()=>{setMinimized(false);onPresentationChange?.(true);}} onClose={closePlayer} /> : <div className="youtube-player-placeholder" role="status"><strong>{selected.title}</strong><p>{visible?"Opening video…":"Video paused while the app is hidden."}</p></div>}{watchRecommendations}</div>}
          {!selected.approved && <div className="youtube-unavailable"><h2>{selected.title}</h2><p>{selected.temporaryError?"Something went wrong. Check your connection and retry.":"Embedded playback is unavailable for this video."}</p>{selected.temporaryError&&<button type="button" onClick={()=>void request("lookup",selected.id,true)} disabled={busy}>Retry</button>}<a href={youtubeWatchUrl(selected.id)!} target="_blank" rel="noopener">Open on YouTube</a></div>}
          {!selected.approved && watchRecommendations}
          {!minimized&&shortMode&&nextShort&&<small className="youtube-short-swipe">Swipe up for the next short</small>}
          </div>
          {shortMode&&nextShort&&<button type="button" className="youtube-short-preview" aria-label={"Next short "+nextShort.title} onClick={()=>adjacent(1)}>{nextShort.thumbnail&&<Image src={nextShort.thumbnail} alt="" width={320} height={180} unoptimized />}<strong>{nextShort.title}</strong><small>Next video</small></button>}
        </div>
      </dialog>)}
  </section>;
}
export function YoutubeTab() {
  const [visible, setVisible] = useState(false);
  return <div className="app-shell youtube-shell">
    <aside className="sidebar"><div className="brand"><span><Headphones /></span><strong>Pod</strong></div><YoutubeNavigation visible={visible} /><div className="sidebar-footer"><a href="/youtube/privacy">Privacy &amp; terms</a></div></aside>
    <main className="main-content"><header className="topbar"><button className="mobile-brand" onClick={() => navigate("/")}><Headphones /> Pod</button><div className="topbar-actions"><ThemePicker listener /></div></header>
      <div className="content-wrap"><YoutubePanel onBack={() => navigate("/")} onVisibilityChange={setVisible} /></div>
    </main><YoutubeNavigation mobile visible={visible} />
  </div>;
}




