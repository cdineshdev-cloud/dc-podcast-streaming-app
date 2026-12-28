"use client";

import { useEffect, useRef } from "react";
import { Download, Pause, Play, ThumbsDown, ThumbsUp, Trash2, X } from "lucide-react";
import { displayEpisodeDescription, formatTime } from "@/lib/format";
import { usePlayer } from "@/components/player/player-provider";
import type { Episode } from "@/types/podcast";

export function EpisodeRow({ episode, queue, onYoutube, youtubeAvailable, shared = false }: { episode: Episode; queue: Episode[]; embedded?: boolean; onYoutube?: (episode: Episode) => void; youtubeAvailable?: boolean; shared?: boolean }) {
  const player = usePlayer();
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    if (shared) row.current?.scrollIntoView?.({ block: "center", behavior: "instant" });
  }, [shared, episode.id]);
  // The catalogue can replace a recording while the previous revision stays
  // available offline. Match the exact media identity, just like playEpisode.
  const video = Boolean(episode.youtubeVideoId);
  const restricted = player.isOnlineOnly?.(episode) ?? episode.playlistAvailability === "online-only";
  const offlineOnly = player.isOfflineOnly?.(episode) ?? episode.playlistAvailability === "offline-only";
  const eligible = player.canDownload?.(episode) ?? (!restricted && !video && !!episode.audioUrl);
  const description=displayEpisodeDescription(episode.title,episode.description);
  const isCurrent = !video && player.current?.id === episode.id && player.current.audioUrl === episode.audioUrl;
  const state = player.states[episode.id];
  const downloaded = player.downloads.some((item) => item.episodeId === episode.id && item.audioUrl === episode.audioUrl);
  const progress = player.downloadProgress[episode.id];
  const downloading = !video && typeof progress === "number" && progress > 0 && !downloaded;
  const needsDownload = !video && offlineOnly && !downloaded;
  const percent = episode.duration ? Math.min(100, ((state?.progress ?? 0) / episode.duration) * 100) : 0;

  return (
    <article ref={row} data-shared-episode={shared ? episode.id : undefined} className={`episode-row ${isCurrent ? "is-current" : ""}`}>
      <button
        className={`episode-play${downloading ? " is-downloading" : ""}${needsDownload ? " is-download-first" : ""}`}
        onClick={() =>
          video
            ? onYoutube?.(episode)
            : downloading && needsDownload
              ? player.cancelDownload(episode.id)
              : needsDownload
                ? void player.download(episode)
                : void player.playEpisode(episode, queue)
        }
        disabled={video && !youtubeAvailable}
        aria-label={
          downloading && needsDownload
            ? `Downloading ${episode.title}: ${Math.round(progress)}%`
            : needsDownload
              ? `Download to listen: ${episode.title}`
              : `${isCurrent && (player.playing || player.loading) ? "Pause" : "Play"} ${episode.title}`
        }
      >
        {downloading ? (
          <span className="episode-download-ring" aria-hidden="true">
            <svg viewBox="0 0 44 44" className="episode-ring-svg">
              <circle className="episode-ring-track" cx="22" cy="22" r="19" />
              <circle
                className="episode-ring-fill"
                cx="22"
                cy="22"
                r="19"
                strokeDasharray={119.38}
                strokeDashoffset={119.38 * (1 - Math.min(100, Math.max(0, progress)) / 100)}
              />
            </svg>
            <span className="episode-ring-percent">{Math.round(progress)}%</span>
          </span>
        ) : needsDownload ? (
          <Download />
        ) : isCurrent && (player.playing || player.loading) ? (
          <Pause />
        ) : (
          <Play />
        )}
      </button>
      <div className="episode-copy">
        <div className="episode-title-line">
          <span className="episode-number">{episode.episodeNumber}</span>
          <h3>{episode.title}</h3>
        </div>
        {description ? <p>{description}</p> : null}
        <div className="episode-meta">{shared ? <strong role="status">Shared episode</strong> : null}<span>{formatTime(episode.duration)}</span>{video ? <span>YouTube · {youtubeAvailable ? "Watch online" : "Unavailable"}</span> : null}{!video && restricted && downloaded ? <span>Saved copy retained</span> : !video && downloaded ? <span className="success-text">Offline ready</span> : null}{!video && offlineOnly && !downloaded ? <span>Offline only · Download to listen</span> : !video && restricted && !downloaded ? <span>Online only</span> : null}</div>
        {player.downloadErrors[episode.id] ? <p className="episode-download-error" role="status">{player.downloadErrors[episode.id]}</p> : null}
        {percent > 0 && percent < 95 ? <div className="resume-bar" role="progressbar" aria-label={`Listening progress: ${episode.title}`} aria-valuenow={Math.round(percent)}><span style={{ width: `${percent}%` }} /></div> : null}
      </div>
      <div className="episode-actions">
        <button className={state?.reaction === "like" ? "active" : ""} onClick={() => void player.react(episode.id, "like")} aria-label={`Like episode: ${episode.title}`} aria-pressed={state?.reaction === "like"}><ThumbsUp /></button>
        <button className={state?.reaction === "dislike" ? "active" : ""} onClick={() => void player.react(episode.id, "dislike")} aria-label={`Dislike episode: ${episode.title}`} aria-pressed={state?.reaction === "dislike"}><ThumbsDown /></button>
        {!video && (progress && !downloaded ? (
          <button onClick={() => player.cancelDownload(episode.id)} aria-label={`Cancel offline download: ${episode.title}`}><X /></button>
        ) : downloaded ? (
          <button onClick={() => void player.removeDownload(episode)} aria-label={`Remove offline download: ${episode.title}`}><Trash2 /></button>
        ) : eligible ? (
          <button onClick={() => void player.download(episode)} aria-label={`Download inside app: ${episode.title}`}><Download /></button>
        ) : null)}
        {!video && progress ? <span className="download-progress" role="progressbar" aria-label={`Download progress: ${episode.title}`} aria-valuenow={progress}>{progress}%</span> : null}
      </div>
    </article>
  );
}
