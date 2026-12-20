"use client";

import { ChevronUp, Pause, Play, RotateCcw, RotateCw, SkipBack, SkipForward, Volume2, VolumeX } from "lucide-react";
import { usePlayer } from "@/components/player/player-provider";
import { CoverArt } from "@/components/public/cover-art";
import { formatTime } from "@/lib/format";

export function MiniPlayer() {
  const player = usePlayer();
  if (!player.current) return null;
  return (
    <section className="mini-player" aria-label="Audio player">
      <button className="now-playing-summary" onClick={player.toggleExpanded} aria-label="Open Now Playing" aria-haspopup="dialog">
        <CoverArt src={player.current.coverUrl} title={player.current.title} size="mini" />
        <span><strong>{player.current.title}</strong>{player.current.description.trim() !== player.current.title.trim() ? <small>{player.current.description}</small> : null}</span>
        <ChevronUp aria-hidden="true" />
      </button>
      <div className="player-center">
        <div className="player-controls">
          <button onClick={() => void player.previous()} aria-label="Previous episode"><SkipBack /></button>
          <button onClick={() => player.skip(-10)} aria-label="Rewind 10 seconds"><RotateCcw /><small>10</small></button>
          <button className="primary-control" onClick={() => void player.togglePlay()} aria-label={player.playing ? "Pause" : "Play"}>{player.playing ? <Pause /> : <Play />}</button>
          <button onClick={() => player.skip(10)} aria-label="Forward 10 seconds"><RotateCw /><small>10</small></button>
          <button onClick={() => void player.next()} aria-label="Next episode"><SkipForward /></button>
        </div>
        <div className="player-progress">
          <span>{formatTime(player.currentTime)}</span>
          <input type="range" min="0" max={player.duration || player.current.duration || 1} value={Math.min(player.currentTime, player.duration || player.current.duration || 1)} onChange={(event) => player.seek(Number(event.target.value))} aria-label="Playback position" />
          <span>-{formatTime(Math.max(0, (player.duration || player.current.duration) - player.currentTime))}</span>
        </div>
      </div>
      <div className="volume-control">
        <button onClick={() => player.setVolume(player.volume ? 0 : 1)} aria-label={player.volume ? "Mute" : "Unmute"}>{player.volume ? <Volume2 /> : <VolumeX />}</button>
        <input type="range" min="0" max="1" step="0.05" value={player.volume} onChange={(event) => player.setVolume(Number(event.target.value))} aria-label="Volume" />
      </div>
    </section>
  );
}
