"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { usePlayer, usePlayerProgress } from "@/components/player/player-provider";
import { makeStudyDesktopPodState, readStudyDesktopParentMessage, STUDY_DESKTOP_EMBED_PATH, STUDY_DESKTOP_ORIGIN } from "@/lib/study-desktop-embed";

const validFrame = () => window.parent !== window && window.location.pathname === STUDY_DESKTOP_EMBED_PATH && window.location.search === "";

/** Mounted only alongside the dedicated embedded public listener. Uses the
 * existing player state/commands, with one bounded, fixed-message protocol.
 * Never selects tracks or forwards any URLs, IDs, tokens, or records. */
export function StudyDesktopPodBridge() {
  const player = usePlayer();
  const progress = usePlayerProgress();
  const snapshot = useMemo(() => makeStudyDesktopPodState({
    current: player.current, queue: player.queue, playing: player.playing,
    currentTime: progress.currentTime, duration: progress.duration,
  }), [player.current, player.queue, player.playing, progress.currentTime, progress.duration]);
  const latest = useRef({ player, snapshot });
  // Report only committed React state, rather than mutating during a
  // potentially interrupted render.
  useEffect(() => { latest.current = { player, snapshot }; }, [player, snapshot]);

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const last = useRef({ payload: "", semantic: "", at: -Infinity });
  const mounted = useRef(false);
  const ready = useRef(false);
  const clear = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const report = useCallback((force = false) => {
    if (!mounted.current || !validFrame()) return;
    const s = latest.current.snapshot;
    const payload = JSON.stringify(s);
    const semantic = JSON.stringify([s.playing, s.hasTrack, s.title, s.canPrevious, s.canNext, s.durationSeconds]);
    if (!force && payload === last.current.payload) { clear(); return; }
    const now = performance.now();
    const flush = () => {
      clear();
      if (!mounted.current || !validFrame()) return;
      const next = latest.current.snapshot;
      window.parent.postMessage(next, STUDY_DESKTOP_ORIGIN);
      last.current = {
        payload: JSON.stringify(next),
        semantic: JSON.stringify([next.playing, next.hasTrack, next.title, next.canPrevious, next.canNext, next.durationSeconds]),
        at: performance.now(),
      };
    };
    if (force || semantic !== last.current.semantic || now - last.current.at >= 1000) flush();
    else if (timer.current === null) timer.current = setTimeout(flush, Math.max(0, 1000 - (now - last.current.at)));
  }, [clear]);

  useEffect(() => {
    if (!validFrame()) return;
    mounted.current = true;
    const announce = () => {
      window.parent.postMessage({ type: "study-desktop-pod-ready" }, STUDY_DESKTOP_ORIGIN);
      report(true);
    };
    const receive = (event: MessageEvent) => {
      if (!mounted.current || !validFrame()) return;
      const message = readStudyDesktopParentMessage(event, window.parent);
      if (!message) return;
      if (message.type === "study-desktop-pod-hello") { announce(); return; }
      // The existing provider owns actual play/pause semantics, including
      // async track loading/cancellation and browser playback errors.
      const active = latest.current.player;
      if (!active.current) return;
      let result: Promise<void>;
      switch (message.action) {
        case "play": result = active.setPlayback(true); break;
        case "pause": result = active.setPlayback(false); break;
        case "previous": if (!latest.current.snapshot.canPrevious) return; result = active.previous(); break;
        case "next": if (!latest.current.snapshot.canNext) return; result = active.next(); break;
      }
      // A cross-origin browser may deny autoplay. Never claim playback
      // succeeded: report current actual provider state, including failure.
      void result.then(() => report(true), () => report(true));
    };
    window.addEventListener("message", receive);
    if (!ready.current) { ready.current = true; announce(); }
    return () => { mounted.current = false; clear(); window.removeEventListener("message", receive); };
  }, [clear, report]);

  useEffect(() => { report(); }, [report, snapshot, player.playbackError]);
  return null;
}
