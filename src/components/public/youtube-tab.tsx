"use client";
import "./pod-listener.css";
import "./youtube-tab.css";
import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Download, Headphones, Home, Library, Search, PlaySquare } from "lucide-react";
import { ThemePicker } from "./theme-picker";
import { parseYoutubeVideo, youtubeVideoId, youtubeWatchUrl, type YoutubeResult } from "@/lib/youtube-link";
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
export function YoutubePanel({ onBack, onVisibilityChange, remote = false }: { onBack?: () => void; onVisibilityChange?: (visible: boolean) => void; remote?: boolean } = {}) {
  const [query, setQuery] = useState(""), [link, setLink] = useState(""), [results, setResults] = useState<YoutubeResult[]>([]), [selected, setSelected] = useState<{ id: string; title: string; approved: boolean } | null>(null), [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const [visible, setVisible] = useState(true);
  const pending = useRef<AbortController | null>(null);
  const frameBox = useRef<HTMLDivElement>(null);
  useEffect(() => { if(remote){setVideoPanelActive(true);return ()=>setVideoPanelActive(false);} },[remote]);
  const [largeEnough, setLargeEnough] = useState(false), [inView, setInView] = useState(false);
  const [activeAllowed, setActiveAllowed] = useState(false);
  const stopVideo = useCallback(() => {
    pending.current?.abort();
    setActiveAllowed(false);
  }, []);
  const status = useYoutubeAvailability(true, 15_000, stopVideo);
  useEffect(() => { onVisibilityChange?.(status.visible); }, [status.visible, onVisibilityChange]);
  useEffect(() => {
    const check = () => { setVisible(document.visibilityState === "visible"); if (document.visibilityState !== "visible") stopVideo(); };
    const leave = stopVideo;
    document.addEventListener("visibilitychange", check); window.addEventListener("pagehide", leave);
    return () => { pending.current?.abort(); document.removeEventListener("visibilitychange", check); window.removeEventListener("pagehide", leave); };
  }, [stopVideo]);
  useEffect(() => {
    if (!frameBox.current || !selected?.approved) return;
    const box = frameBox.current;
    const isFullscreen=()=>!!document.fullscreenElement&&box.contains(document.fullscreenElement);
    const size = () => { if(isFullscreen()){setLargeEnough(true);return;}const r = box.getBoundingClientRect(); setLargeEnough(r.width >= 200 && r.height >= 200); if (r.width < 200 || r.height < 200) stopVideo(); };
    const observer = new ResizeObserver(size); observer.observe(box); size();
    let entered = false;
    const intersection = new IntersectionObserver(([entry]) => {
      const show = isFullscreen() || (entry.isIntersecting && entry.intersectionRatio >= .5);
      setInView(show);
      if (entered && !show) stopVideo();
      if (show) entered = true;
    }, { threshold: [.5] });
    intersection.observe(box);
    box.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    return () => { observer.disconnect(); intersection.disconnect(); };

  }, [selected, stopVideo]);
  async function request(action: "search" | "lookup", value: string) {
    pending.current?.abort();
    const controller = new AbortController(); pending.current = controller;
    let timedOut = false;
    const timeout = window.setTimeout(() => { timedOut = true; controller.abort(); }, 12_000);
    setBusy(true); setMessage(""); setActiveAllowed(false); setInView(false); setLargeEnough(false); setSelected(null);
    try {
      const data = await youtubeRequest(action === "search" ? { action, query: value } : { action, id: value }, controller.signal);
      if (controller.signal.aborted || document.visibilityState !== "visible") return;
      if (action === "search") {
        const found = Array.isArray(data.results) ? data.results.filter((x: YoutubeResult) => typeof x.id === "string" && youtubeVideoId.test(x.id) && typeof x.title === "string" && typeof x.channel === "string").slice(0, 12) : [];
        setResults(found);
        if (!found.length) setMessage("No YouTube videos matched this search.");
      } else {
        setSelected({ id: value, title: typeof data.title === "string" ? data.title : "YouTube video", approved: data.id === value && data.approved === true });
        setActiveAllowed(data.id === value && data.approved === true);
      }
    } catch (error) {
      if (!controller.signal.aborted || (timedOut && pending.current === controller && document.visibilityState === "visible")) {
        if (action === "lookup") setSelected({ id: value, title: "YouTube video", approved: false });
        setMessage(timedOut ? "YouTube request timed out. Try again or open a video on YouTube." : error instanceof Error ? error.message : "YouTube is unavailable.");
      }
    } finally {
      window.clearTimeout(timeout);
      if (pending.current === controller) { pending.current = null; setBusy(false); }
    }
  }
  const parsedLink = parseYoutubeVideo(link);
  const frame = Boolean(status.visible && status.available && visible && activeAllowed && selected?.approved && largeEnough && inView);
  const selectedIndex = selected ? results.findIndex(item=>item.id===selected.id) : -1;
  const adjacent = (step:number)=>{const item=results[selectedIndex+step];if(selectedIndex>=0&&item&&!busy&&status.available)void request("lookup",item.id);};
  const back = onBack ?? (() => navigate("/"));
  return <section className="content-section youtube-panel"><div className="page-title"><span className="eyebrow">Online videos · YouTube</span><h1>YouTube</h1><a className="youtube-attribution" href="https://www.youtube.com/" target="_blank" rel="noopener"><Image src="/youtube-icon-red-20.svg" alt="" width={29} height={20} unoptimized /> YouTube content source</a><p>Search and watch through the official YouTube player. Pod downloads and audio stay separate.</p></div>
      {!status.visible ? <><p role="status">YouTube is disabled or unavailable.</p><button className="playlist-back" onClick={back}><ArrowLeft /> Back to Pod</button></> : <>
        {!status.available && <p role="status">YouTube search and embedded playback are not configured. You can still open a video link on YouTube.</p>}
        <form className="youtube-form" onSubmit={event => { event.preventDefault(); if (status.available && !busy && query.trim().length >= 2) void request("search", query.trim()); }}>
          <label htmlFor="youtube-search">Search YouTube</label><div><input id="youtube-search" maxLength={100} value={query} onChange={e => setQuery(e.target.value)} disabled={!status.available} placeholder="Tamil or English video titles" /><button disabled={!status.available || busy || query.trim().length < 2}>Search</button></div>
        </form>
        <form className="youtube-form" onSubmit={event => { event.preventDefault(); if (parsedLink && status.available && !busy) void request("lookup", parsedLink); }}>
          <label htmlFor="youtube-link">YouTube or YouTube Music video link</label><div><input id="youtube-link" maxLength={512} value={link} onChange={e => setLink(e.target.value)} placeholder="Paste a watch link" /><button disabled={!status.available || busy || !parsedLink}>Watch</button></div>
          {parsedLink && <a href={youtubeWatchUrl(parsedLink)!} target="_blank" rel="noopener">Open on YouTube</a>}
        </form>
        <details className="youtube-privacy"><summary>YouTube privacy and terms</summary><p>When you submit a search or Watch request, Pod sends only the search words or video ID to the YouTube Data API. Results are kept in memory temporarily, not saved to your learning library, account or downloads. Pod does not collect your YouTube credentials. The embedded YouTube player receives your browser referrer and may collect playback and device data under Google&apos;s policy. If a video cannot be checked or is not eligible, open it directly on YouTube.</p><p><a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener">YouTube Terms of Service</a> · <a href="https://policies.google.com/privacy" target="_blank" rel="noopener">Google Privacy Policy</a>{status.contact && <> · <a href={"mailto:" + status.contact}>Privacy contact</a></>}</p></details>
        {busy && <p role="status">Checking YouTube…</p>}{message && <p role="status">{message}</p>}
        {selected && <section className="youtube-selected" aria-label="Selected YouTube video"><h2>{selected.title}</h2>{selected.approved && <div ref={frameBox} className="youtube-frame-box">{frame ? <OfficialYoutubePlayer key={selected.id} id={selected.id} title={selected.title} remote={remote} canPrevious={selectedIndex>0} canNext={selectedIndex>=0&&selectedIndex<results.length-1} onAdjacent={adjacent} /> : <p>Video paused or player area unavailable. Check again to watch.</p>}</div>}{!selected.approved && <p>Embedded playback is unavailable for this video.</p>}<div className="youtube-result-actions"><a href={youtubeWatchUrl(selected.id)!} target="_blank" rel="noopener">Open on YouTube</a>{selected.approved && !frame && <button onClick={() => void request("lookup", selected.id)} disabled={busy}>Check and watch again</button>}<button onClick={() => { setSelected(null); setActiveAllowed(false); }}>Close player</button></div></section>}
        {results.length > 0 && <section aria-label="YouTube search results" className="youtube-results"><h2>YouTube results</h2>{results.map((item, index) => <article key={item.id}><div><strong>{item.title}</strong><small>{item.channel} · YouTube</small></div><div className="youtube-result-actions"><button aria-label={"Watch " + item.title + " (result " + (index + 1) + ")"} disabled={busy || !status.available} onClick={() => void request("lookup", item.id)}>Watch</button><a aria-label={"Open on YouTube: " + item.title + " (result " + (index + 1) + ")"} href={youtubeWatchUrl(item.id)!} target="_blank" rel="noopener">Open on YouTube</a></div></article>)}</section>}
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
