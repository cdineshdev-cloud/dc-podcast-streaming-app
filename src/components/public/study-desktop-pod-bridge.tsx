"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { usePlayer, usePlayerProgress } from "@/components/player/player-provider";
import { makeStudyDesktopPodState, readStudyDesktopParentMessage, STUDY_DESKTOP_EMBED_PATH, STUDY_DESKTOP_ORIGIN } from "@/lib/study-desktop-embed";

import { dispatchVideoRemote, getVideoRemote, isVideoPanelActive, subscribeVideoRemote } from "@/lib/youtube-remote";
const validFrame = () => window.parent !== window && window.location.pathname === STUDY_DESKTOP_EMBED_PATH && window.location.search === "";

/** Mounted only alongside the dedicated embedded public listener. Uses the
 * existing player state/commands, with one bounded, fixed-message protocol.
 * Never forwards media URLs, catalog IDs, credentials, or records. */
export function StudyDesktopPodBridge() {
  const player = usePlayer();
  const {current, queue, playing, loading, playbackError} = player;
  const {currentTime, duration} = usePlayerProgress();
  const snapshot = useMemo(() => makeStudyDesktopPodState({
    current, queue, playing, loading, failed: !!playbackError, currentTime, duration,
  }), [current, queue, playing, loading, playbackError, currentTime, duration]);
  const latest = useRef({ player, snapshot });
  // Report only committed React state, rather than mutating during a
  // potentially interrupted render.
  useEffect(() => { latest.current = { player, snapshot }; }, [player, snapshot]);

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const last = useRef({ payload: "", semantic: "", at: -Infinity });
  const mounted = useRef(false);
  const ready = useRef(false);
  const activated = useRef(false);
  const clear = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const currentSnapshot=useCallback(()=>getVideoRemote()?.state??(isVideoPanelActive()?makeStudyDesktopPodState({playing:false,current:null,queue:[],currentTime:0,duration:0}):latest.current.snapshot),[]);
  const report = useCallback((force = false) => {
    if (!mounted.current || !ready.current || !validFrame()) return;
    const s = currentSnapshot();
    const payload = JSON.stringify(s);
    const semantic = JSON.stringify([s.playing, s.loading, s.failed, s.hasTrack, s.title, s.canPrevious, s.canNext, s.canSeek, s.durationSeconds,s.type,s.type==="study-desktop-pod-video-state"?s.playbackEpoch:0]);
    if (!force && payload === last.current.payload) { clear(); return; }
    const now = performance.now();
    const flush = () => {
      clear();
      if (!mounted.current || !ready.current || !validFrame()) return;
      const next = currentSnapshot();
      if(next.type==="study-desktop-pod-video-state" && !last.current.payload.includes("study-desktop-pod-video-state"))window.parent.postMessage(makeStudyDesktopPodState({playing:false,current:null,queue:[],currentTime:0,duration:0}),STUDY_DESKTOP_ORIGIN);
      window.parent.postMessage(next, STUDY_DESKTOP_ORIGIN);
      last.current = {
        payload: JSON.stringify(next),
        semantic: JSON.stringify([next.playing, next.loading, next.failed, next.hasTrack, next.title, next.canPrevious, next.canNext, next.canSeek, next.durationSeconds,next.type,next.type==="study-desktop-pod-video-state"?next.playbackEpoch:0]),
        at: performance.now(),
      };
    };
    if (force || semantic !== last.current.semantic || now - last.current.at >= 1000) flush();
    else if (timer.current === null) timer.current = setTimeout(flush, Math.max(0, 1000 - (now - last.current.at)));
  }, [clear,currentSnapshot]);

  useEffect(() => {
    if (!validFrame()) return;
    mounted.current = true;
    const postTheme = () => { if (!mounted.current || !validFrame()) return; const rs = getComputedStyle(document.documentElement), bs = getComputedStyle(document.body); const bg = rs.getPropertyValue("--bg").trim() || bs.backgroundColor || rs.backgroundColor || ""; const chrome = rs.getPropertyValue("--surface").trim() || rs.getPropertyValue("--chrome").trim() || bs.backgroundColor || bg; const edge = rs.getPropertyValue("--border").trim() || rs.getPropertyValue("--edge").trim() || rs.color || ""; const ink = rs.getPropertyValue("--text").trim() || rs.getPropertyValue("--ink").trim() || bs.color || rs.color || ""; window.parent.postMessage({ type: "study-desktop-pod-theme", v: 1, bg, chrome, edge, ink }, STUDY_DESKTOP_ORIGIN); }; const announce = () => {
      ready.current = true;
      window.parent.postMessage({ type: "study-desktop-pod-ready", v: 1 }, STUDY_DESKTOP_ORIGIN); postTheme();
      report(true);
    };
    const receive = (event: MessageEvent) => {
      if (!mounted.current || !validFrame()) return;
      if (event.source === window.parent && event.origin === STUDY_DESKTOP_ORIGIN && event.data && typeof event.data === "object") { const data = event.data as { type?: unknown; v?: unknown; active?: unknown }; if (data.type === "study-desktop-pod-pip" && data.v === 1 && typeof data.active === "boolean") { document.documentElement.dataset.podPip = data.active ? "true" : ""; return; } } const message = readStudyDesktopParentMessage(event, window.parent);
      if (!message) return;
      if (message.type === "study-desktop-pod-hello") { announce(); return; }
      if (!ready.current) return;
      // The existing provider owns actual play/pause semantics, including
      // async track loading/cancellation and browser playback errors.
      if(message.type==="study-desktop-pod-video-command") {
        dispatchVideoRemote(message,activated.current);
        report(true);return;
      }
      // The legacy command protocol is audio-only. A stale audio command
      // must never start or manipulate a currently selected video.
      if(isVideoPanelActive()||message.action==="speed")return;
      const active = latest.current.player;
      if (!active.current) return;
      // Host messages cannot manufacture trusted in-frame user activation.
      // Require the first local play/interaction before remote commands that may start media.
      if (!activated.current && message.action !== "pause" && message.action !== "seek") { report(true); return; }
      let result: Promise<void>;
      switch (message.action) {
        case "play": result = active.setPlayback(true); break;
        case "pause": result = active.setPlayback(false); break;
        case "previous": if (!latest.current.snapshot.canPrevious) return; result = active.previous(); break;
        case "next": if (!latest.current.snapshot.canNext) return; result = active.next(); break;
        case "seek": if (!latest.current.snapshot.canSeek) return; active.seek(Math.min(message.seconds, latest.current.snapshot.durationSeconds ?? 0)); result = Promise.resolve(); break;
      }
      // A cross-origin browser may deny autoplay. Never claim playback
      // succeeded: report current actual provider state, including failure.
      void result.then(() => report(true), () => report(true));
    };
    const localActivation = (event: Event) => {
      if (!event.isTrusted) return;
      if (event instanceof KeyboardEvent && !["Enter", " "].includes(event.key)) return;
      const target = event.target;
      if (!(target instanceof Element) || !target.closest("button")) return;
      if (navigator.userActivation && !navigator.userActivation.isActive) return;
      activated.current = true;
    };
    document.addEventListener("click", localActivation, true);
    document.addEventListener("keydown", localActivation, true);
    const themeObserver = new MutationObserver(() => { if (ready.current) postTheme(); }); themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme", "style"] }); window.addEventListener("message", receive);
    // Readiness is a handshake, not an iframe load event.
    return () => { mounted.current = false; ready.current = false; activated.current = false; clear(); themeObserver.disconnect(); delete document.documentElement.dataset.podPip; window.removeEventListener("message", receive); document.removeEventListener("click", localActivation, true); document.removeEventListener("keydown", localActivation, true); };
  }, [clear, report]);

  useEffect(() => { report(); }, [report, snapshot]);
  useEffect(()=>subscribeVideoRemote(()=>report()),[report]);
  return null;
}

