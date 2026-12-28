"use client";

import { useCallback, useEffect, useId, useRef, useState, type PointerEvent } from "react";
import { Maximize2, Pause, Play, RotateCcw, RotateCw, Volume2, VolumeX, X } from "lucide-react";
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
  const lastAudibleVolume = useRef(0.5);
  const sectionRef = useRef<HTMLElement>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const offsetRef = useRef({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragMovedRef = useRef(false);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number; minX: number; maxX: number; minY: number; maxY: number } | null>(null);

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

  function toggleMute() {
    if (player.volume > 0) {
      lastAudibleVolume.current = player.volume;
      player.setVolume(0);
    } else player.setVolume(lastAudibleVolume.current);
  }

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
  }

  if (!player.current) return null;
  const seekPercent = duration > 0 ? Math.min(100, Math.max(0, (scrub.position / duration) * 100)) : 0;

  return (
    <section
      ref={sectionRef}
      className={`mini-player pod-audio-mini pod-mac-pip${dragging ? " is-dragging" : ""}`}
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
      aria-label="Audio player"
    >
      <div className="pod-mac-pip-grip" title="Drag to move (double-click to reset)" aria-hidden="true">
        <span />
      </div>

      <div className="pod-audio-mini-stage pod-mac-pip-stage" aria-hidden="true">
        <CoverArt src={player.current.coverUrl} title={player.current.title} size="hero" decorative />
      </div>

      <div className="pod-mac-pip-dock">
        <div className="player-progress pod-mac-pip-progress">
          <span aria-hidden="true">{formatTime(scrub.position)}</span>
          <input
            type="range"
            min="0"
            {...scrub.inputProps}
            className={`apple-slider pod-2027-slider${player.loading && !player.playbackError ? " is-loading" : ""}`}
            style={{ ...scrub.inputProps.style, ["--apple-slider-pct" as string]: `${seekPercent}%` }}
            aria-label="Playback position"
          />
          <span aria-hidden="true">{displayRemainingTime(scrub.position, duration)}</span>
        </div>

        <div className="pod-mac-pip-icons">
          <button onClick={() => player.skip(-10)} aria-label="Rewind 10 seconds">
            <RotateCcw size={17} strokeWidth={1.65} />
            <small aria-hidden="true">10</small>
          </button>
          <button className="primary-control" onClick={() => void player.togglePlay()} aria-label={playRequested ? "Pause" : "Play"}>
            {playRequested ? <Pause size={18} strokeWidth={1.75} /> : <Play size={18} strokeWidth={1.75} />}
          </button>
          <button onClick={() => player.skip(10)} aria-label="Forward 10 seconds">
            <RotateCw size={17} strokeWidth={1.65} />
            <small aria-hidden="true">10</small>
          </button>
          <button onClick={toggleMute} aria-label={player.volume ? "Mute" : "Unmute"}>
            {player.volume ? <Volume2 size={17} strokeWidth={1.65} /> : <VolumeX size={17} strokeWidth={1.65} />}
          </button>
          <button
            className="now-playing-summary pod-mac-pip-expand"
            onClick={player.toggleExpanded}
            aria-label="Open Now Playing"
            aria-describedby={summaryDescriptionId}
            aria-haspopup="dialog"
          >
            <Maximize2 size={16} strokeWidth={1.65} aria-hidden="true" />
            <span id={summaryDescriptionId} className="sr-only">
              {player.current.title}
              {player.playbackError ? " Playback unavailable. Tap Play to retry." : player.loading ? " Buffering…" : player.current.description.trim() !== player.current.title.trim() ? ` ${player.current.description}` : ""}
            </span>
          </button>
          <button onClick={player.dismiss} aria-label="Close audio player">
            <X size={17} strokeWidth={1.65} aria-hidden="true" />
          </button>
        </div>
      </div>

      <PlaybackStrip elapsed={progress.currentTime} duration={duration} />
    </section>
  );
}
