"use client";

import { useCallback, useEffect, useId, useRef, useState, type PointerEvent } from "react";
import { Pause, Play, X } from "lucide-react";
import { usePlayer, usePlayerProgress } from "@/components/player/player-provider";
import { CoverArt } from "@/components/public/cover-art";
import { formatTime } from "@/lib/format";
import { usePlaybackScrub } from "./use-playback-scrub";
import { displayRemainingTime } from "./playback-controls";
import { PlaybackStrip } from "./watch-ui";

export function MiniPlayer() {
  const player = usePlayer();
  const summaryDescriptionId = useId();
  const progress = usePlayerProgress();
  const duration = progress.duration || player.current?.duration || 0;
  const scrub = usePlaybackScrub(player.current ? player.current.id + ":" + player.current.audioUrl : undefined, progress.currentTime, duration, player.seek);
  const playRequested = player.playing || player.loading;
  const sectionRef = useRef<HTMLElement>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const offsetRef = useRef({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragMovedRef = useRef(false);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number; minX: number; maxX: number; minY: number; maxY: number } | null>(null);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleHide = useCallback((delayMs = 2500) => {
    clearHideTimer();
    if (!playRequested || dragging || hovered) return;
    hideTimerRef.current = setTimeout(() => {
      setControlsVisible(false);
      hideTimerRef.current = null;
    }, delayMs);
  }, [clearHideTimer, dragging, hovered, playRequested]);

  useEffect(() => {
    if (!playRequested || dragging || hovered || !controlsVisible) {
      clearHideTimer();
      return;
    }
    scheduleHide(2500);
    return clearHideTimer;
  }, [playRequested, dragging, hovered, controlsVisible, scheduleHide, clearHideTimer]);

  const clampToViewport = useCallback((candidate: { x: number; y: number }) => {
    const el = sectionRef.current;
    if (!el) return candidate;
    const box = el.getBoundingClientRect();
    const margin = 12;
    const baseLeft = box.left - offsetRef.current.x;
    const baseTop = box.top - offsetRef.current.y;
    const minX = margin - baseLeft;
    const maxX = Math.max(minX, window.innerWidth - margin - (baseLeft + box.width));
    const minY = margin - baseTop;
    const maxY = Math.max(minY, window.innerHeight - margin - (baseTop + box.height));
    return {
      x: Math.round(Math.min(maxX, Math.max(minX, candidate.x))),
      y: Math.round(Math.min(maxY, Math.max(minY, candidate.y))),
    };
  }, []);

  useEffect(() => {
    offsetRef.current = offset;
  }, [offset]);

  useEffect(() => {
    const reclamp = () => {
      setOffset((prev) => {
        if (!prev.x && !prev.y) return prev;
        const clamped = clampToViewport(prev);
        return clamped.x === prev.x && clamped.y === prev.y ? prev : clamped;
      });
    };
    window.addEventListener("resize", reclamp);
    const el = sectionRef.current;
    const observer = typeof ResizeObserver !== "undefined" && el ? new ResizeObserver(reclamp) : null;
    if (el && observer) observer.observe(el);
    return () => {
      window.removeEventListener("resize", reclamp);
      observer?.disconnect();
    };
  }, [clampToViewport, player.current?.id]);

  function onDragStart(event: PointerEvent<HTMLElement>) {
    const target = event.target as HTMLElement | null;
    if (target?.closest("button, input, a")) return;
    if (event.button !== 0 && event.pointerType === "mouse") return;
    event.preventDefault();
    const box = sectionRef.current?.getBoundingClientRect();
    if (!box) return;
    const margin = 12;
    const baseLeft = box.left - offsetRef.current.x;
    const baseTop = box.top - offsetRef.current.y;
    const minX = margin - baseLeft;
    const maxX = Math.max(minX, window.innerWidth - margin - (baseLeft + box.width));
    const minY = margin - baseTop;
    const maxY = Math.max(minY, window.innerHeight - margin - (baseTop + box.height));
    dragMovedRef.current = false;
    dragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      origX: offsetRef.current.x,
      origY: offsetRef.current.y,
      minX,
      maxX,
      minY,
      maxY,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
    setControlsVisible(true);
    clearHideTimer();
  }
  function onDragMove(event: PointerEvent<HTMLElement>) {
    const d = dragRef.current;
    if (!d) return;
    const dx = event.clientX - d.startX;
    const dy = event.clientY - d.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) dragMovedRef.current = true;
    const nextX = Math.min(d.maxX, Math.max(d.minX, d.origX + dx));
    const nextY = Math.min(d.maxY, Math.max(d.minY, d.origY + dy));
    setOffset({ x: Math.round(nextX), y: Math.round(nextY) });
  }
  function onDragEnd(event: PointerEvent<HTMLElement>) {
    if (!dragRef.current) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setDragging(false);
    setOffset((prev) => clampToViewport(prev));
    if (!dragMovedRef.current && playRequested) {
      setControlsVisible((v) => !v);
    }
  }

  if (!player.current) return null;
  const seekPercent = duration > 0 ? Math.min(100, Math.max(0, (scrub.position / duration) * 100)) : 0;
  const showOverlay = controlsVisible || !playRequested || dragging || hovered;

  return (
    <section
      ref={sectionRef}
      className={`mini-player pod-audio-mini pod-pip-mini${dragging ? " is-dragging" : ""}${showOverlay ? " is-overlay-open" : ""}`}
      style={offset.x || offset.y ? { transform: `translate3d(${offset.x}px, ${offset.y}px, 0)` } : undefined}
      onDragStart={(event) => event.preventDefault()}
      onPointerDown={onDragStart}
      onPointerMove={onDragMove}
      onPointerUp={onDragEnd}
      onPointerCancel={onDragEnd}
      onDoubleClick={(event) => {
        const target = event.target as HTMLElement | null;
        if (target?.closest("button, input, a")) return;
        setOffset({ x: 0, y: 0 });
      }}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") {
          setHovered(true);
          setControlsVisible(true);
          clearHideTimer();
        }
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") {
          setHovered(false);
          if (playRequested) scheduleHide(900);
        }
      }}
      onFocusCapture={() => {
        setControlsVisible(true);
        clearHideTimer();
      }}
      aria-label="Audio player"
    >
      <div className="pod-audio-mini-stage" aria-hidden="true">
        <CoverArt src={player.current.coverUrl} title={player.current.title} size="hero" decorative />
      </div>

      <div className="pod-pip-overlay">
        <div className="pod-pip-scrim" aria-hidden="true" />
        <div className="pod-pip-top">
          <button
            className="pod-pip-btn primary-control"
            onClick={() => {
              void player.togglePlay();
              setControlsVisible(true);
            }}
            aria-label={playRequested ? "Pause" : "Play"}
          >
            {playRequested ? <Pause size={16} /> : <Play size={16} />}
          </button>
          <span className="pod-pip-handle" aria-hidden="true" />
          <button
            className="pod-pip-btn pod-audio-mini-close"
            onClick={player.dismiss}
            aria-label="Close audio player"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="pod-pip-footer">
          <button
            className="now-playing-summary pod-pip-summary"
            onClick={player.toggleExpanded}
            aria-label="Open Now Playing"
            aria-describedby={summaryDescriptionId}
            aria-haspopup="dialog"
          >
            <span id={summaryDescriptionId}>
              <strong>{player.current.title}</strong>
              {player.playbackError ? (
                <small role="status">Playback unavailable. Tap Play to retry.</small>
              ) : player.loading ? (
                <small role="status">Buffering…</small>
              ) : player.current.description.trim() !== player.current.title.trim() ? (
                <small>{player.current.description}</small>
              ) : null}
            </span>
            <span className="pod-pip-time" aria-hidden="true">
              {formatTime(scrub.position)} / {displayRemainingTime(scrub.position, duration)}
            </span>
          </button>
          <div className="player-progress pod-pip-progress">
            <input
              type="range"
              min="0"
              {...scrub.inputProps}
              className={`apple-slider pod-2027-slider${player.loading && !player.playbackError ? " is-loading" : ""}`}
              style={{ ...scrub.inputProps.style, ["--apple-slider-pct" as string]: `${seekPercent}%` }}
              aria-label="Playback position"
            />
          </div>
        </div>
      </div>

      <PlaybackStrip elapsed={progress.currentTime} duration={duration} />
    </section>
  );
}
