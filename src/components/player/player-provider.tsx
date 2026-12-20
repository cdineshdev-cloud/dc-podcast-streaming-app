"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  downloadEpisode as saveDownload,
  getDownloads,
  getEpisodeStates,
  getPlayableUrl,
  getPreference,
  removeDownload as deleteDownload,
  saveProgress,
  setPreference,
  setReaction,
} from "@/lib/listener-store";
import type { DownloadRecord, Episode, ListenerEpisodeState, Reaction } from "@/types/podcast";

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3] as const;

interface PlayerContextValue {
  current: Episode | null;
  queue: Episode[];
  playing: boolean;
  currentTime: number;
  duration: number;
  speed: number;
  volume: number;
  repeat: boolean;
  expanded: boolean;
  states: Record<string, ListenerEpisodeState>;
  downloads: DownloadRecord[];
  downloadProgress: Record<string, number>;
  playEpisode: (episode: Episode, queue?: Episode[]) => Promise<void>;
  togglePlay: () => Promise<void>;
  seek: (seconds: number) => void;
  skip: (delta: number) => void;
  next: () => Promise<void>;
  previous: () => Promise<void>;
  setSpeed: (speed: number) => void;
  setVolume: (volume: number) => void;
  toggleRepeat: () => void;
  toggleExpanded: () => void;
  react: (episodeId: string, reaction: Exclude<Reaction, null>) => Promise<void>;
  download: (episode: Episode) => Promise<boolean>;
  downloadErrors: Record<string, string>;
  removeDownload: (episode: Episode) => Promise<void>;
  setSleepTimer: (minutes: number | null) => void;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

export function PlayerProvider({ children }: { children: React.ReactNode }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const objectUrlRef = useRef<string | null>(null);
  const sleepRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSavedRef = useRef(0);
  const [current, setCurrent] = useState<Episode | null>(null);
  const [queue, setQueue] = useState<Episode[]>([]);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeedState] = useState(1);
  const [volume, setVolumeState] = useState(1);
  const [repeat, setRepeat] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [states, setStates] = useState<Record<string, ListenerEpisodeState>>({});
  const [downloads, setDownloads] = useState<DownloadRecord[]>([]);
  const persistenceRequested = useRef(false);
  const pendingDownloads = useRef(new Map<string, { url: string; promise: Promise<boolean> }>());
  const [downloadErrors, setDownloadErrors] = useState<Record<string, string>>({});
  const [downloadProgress, setDownloadProgress] = useState<Record<string, number>>({});

  useEffect(() => {
    void Promise.all([getEpisodeStates(), getDownloads().catch(() => []), getPreference("speed", 1), getPreference("volume", 1)]).then(([savedStates, savedDownloads, savedSpeed, savedVolume]) => {
      setStates(Object.fromEntries(savedStates.map((state) => [state.episodeId, state])));
      setDownloads(savedDownloads);
      setSpeedState(savedSpeed);
      setVolumeState(savedVolume);
    });
  }, []);

  const loadEpisode = useCallback(async (episode: Episode, shouldPlay: boolean) => {
    const audio = audioRef.current;
    if (!audio) return;
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    const playable = await getPlayableUrl(episode.audioUrl);
    objectUrlRef.current = playable.revoke ? playable.url : null;
    audio.src = playable.url;
    audio.load();
    const saved = (await getEpisodeStates()).find((state) => state.episodeId === episode.id);
    audio.currentTime = saved && !saved.completed ? saved.progress : 0;
    if (shouldPlay) await audio.play();
  }, []);

  const playEpisode = useCallback(async (episode: Episode, nextQueue?: Episode[]) => {
    const sameEpisode = current?.id === episode.id;
    if (nextQueue) setQueue(nextQueue);
    if (sameEpisode) {
      const audio = audioRef.current;
      if (audio?.paused) await audio.play(); else audio?.pause();
      return;
    }
    setCurrent(episode);
    await loadEpisode(episode, true);
  }, [current?.id, loadEpisode]);

  const togglePlay = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) await audio.play(); else audio.pause();
  }, []);

  const seek = useCallback((seconds: number) => {
    if (!audioRef.current) return;
    audioRef.current.currentTime = Math.max(0, Math.min(seconds, audioRef.current.duration || seconds));
  }, []);

  const skip = useCallback((delta: number) => seek((audioRef.current?.currentTime ?? 0) + delta), [seek]);

  const moveQueue = useCallback(async (direction: 1 | -1) => {
    if (!current || !queue.length) return;
    const index = queue.findIndex((episode) => episode.id === current.id);
    const nextIndex = index + direction;
    const nextEpisode = queue[nextIndex];
    if (!nextEpisode) return;
    setCurrent(nextEpisode);
    await loadEpisode(nextEpisode, true);
  }, [current, loadEpisode, queue]);

  const next = useCallback(() => moveQueue(1), [moveQueue]);
  const previous = useCallback(() => moveQueue(-1), [moveQueue]);

  const updateSpeed = useCallback((value: number) => {
    if (!SPEEDS.includes(value as (typeof SPEEDS)[number])) return;
    setSpeedState(value);
    if (audioRef.current) audioRef.current.playbackRate = value;
    void setPreference("speed", value);
  }, []);

  const updateVolume = useCallback((value: number) => {
    const nextValue = Math.max(0, Math.min(1, value));
    setVolumeState(nextValue);
    if (audioRef.current) audioRef.current.volume = nextValue;
    void setPreference("volume", nextValue);
  }, []);

  const react = useCallback(async (episodeId: string, reaction: Exclude<Reaction, null>) => {
    const nextReaction = states[episodeId]?.reaction === reaction ? null : reaction;
    await setReaction(episodeId, nextReaction);
    setStates((previousStates) => ({
      ...previousStates,
      [episodeId]: { episodeId, progress: previousStates[episodeId]?.progress ?? 0, completed: previousStates[episodeId]?.completed ?? false, lastPlayedAt: previousStates[episodeId]?.lastPlayedAt ?? new Date().toISOString(), reaction: nextReaction },
    }));
  }, [states]);

  const download = useCallback((episode: Episode): Promise<boolean> => {
    const pending = pendingDownloads.current.get(episode.id);
    if (pending) return pending.url === episode.audioUrl ? pending.promise : Promise.resolve(false);
    const promise = (async () => {
      try {
        setDownloadErrors((value) => {
          const next = { ...value }; delete next[episode.id]; return next;
        });
        setDownloadProgress((value) => ({ ...value, [episode.id]: 1 }));
        if (!persistenceRequested.current) {
          persistenceRequested.current = true;
          void navigator.storage?.persist?.().catch(() => undefined);
        }
        const record = await saveDownload(
          { episodeId: episode.id, audioUrl: episode.audioUrl, title: episode.title },
          undefined,
          (progress) => setDownloadProgress((value) => ({ ...value, [episode.id]: progress || value[episode.id] || 1 })),
        );
        setDownloads((items) => [record, ...items.filter((item) => item.episodeId !== episode.id)]);
        return true;
      } catch (error) {
        const message = error instanceof DOMException && error.name === "QuotaExceededError"
          ? "Not enough device storage." : "Couldn’t download this episode. Check your connection and try again.";
        setDownloadErrors((value) => ({ ...value, [episode.id]: message }));
        return false;
      } finally {
        pendingDownloads.current.delete(episode.id);
        setDownloadProgress((value) => {
          const next = { ...value }; delete next[episode.id]; return next;
        });
      }
    })();
    pendingDownloads.current.set(episode.id, { url: episode.audioUrl, promise });
    return promise;
  }, []);

  const removeDownload = useCallback(async (episode: Episode) => {
    if (pendingDownloads.current.has(episode.id)) return;
    try {
      await deleteDownload(episode.id);
      setDownloads((items) => items.filter((item) => item.episodeId !== episode.id));
    } catch {
      setDownloadErrors((value) => ({ ...value, [episode.id]: "Couldn’t remove this download. Try again." }));
    }
  }, []);

  const setSleepTimer = useCallback((minutes: number | null) => {
    if (sleepRef.current) clearTimeout(sleepRef.current);
    sleepRef.current = minutes ? setTimeout(() => audioRef.current?.pause(), minutes * 60_000) : null;
  }, []);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = speed;
    audio.volume = volume;
  }, [speed, volume]);

  useEffect(() => {
    if (!current || !("mediaSession" in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({ title: current.title, artist: "Pod", album: current.description, artwork: current.coverUrl ? [{ src: current.coverUrl }] : [] });
    const actions: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
      ["play", () => void audioRef.current?.play()],
      ["pause", () => audioRef.current?.pause()],
      ["previoustrack", () => void previous()],
      ["nexttrack", () => void next()],
      ["seekbackward", (details) => skip(-(details.seekOffset ?? 10))],
      ["seekforward", (details) => skip(details.seekOffset ?? 10)],
      ["seekto", (details) => details.seekTime !== undefined && seek(details.seekTime)],
    ];
    for (const [action, handler] of actions) {
      try { navigator.mediaSession.setActionHandler(action, handler); } catch { /* unsupported action */ }
    }
  }, [current, next, previous, seek, skip]);

  useEffect(() => () => {
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    if (sleepRef.current) clearTimeout(sleepRef.current);
  }, []);

  const value = useMemo<PlayerContextValue>(() => ({
    current, queue, playing, currentTime, duration, speed, volume, repeat, expanded, states, downloads, downloadProgress, downloadErrors,
    playEpisode, togglePlay, seek, skip, next, previous, setSpeed: updateSpeed, setVolume: updateVolume,
    toggleRepeat: () => setRepeat((value) => !value), toggleExpanded: () => setExpanded((value) => !value),
    react, download, removeDownload, setSleepTimer,
  }), [current, queue, playing, currentTime, duration, speed, volume, repeat, expanded, states, downloads, downloadProgress, downloadErrors, playEpisode, togglePlay, seek, skip, next, previous, updateSpeed, updateVolume, react, download, removeDownload, setSleepTimer]);

  return (
    <PlayerContext.Provider value={value}>
      {children}
      <audio
        ref={audioRef}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onLoadedMetadata={(event) => setDuration(event.currentTarget.duration || current?.duration || 0)}
        onTimeUpdate={(event) => {
          const time = event.currentTarget.currentTime;
          setCurrentTime(Math.floor(time));
          if (current && time - lastSavedRef.current >= 5) {
            lastSavedRef.current = time;
            void saveProgress(current.id, time, event.currentTarget.duration || current.duration).then(() => setStates((previousStates) => ({
              ...previousStates,
              [current.id]: { episodeId: current.id, progress: time, completed: false, reaction: previousStates[current.id]?.reaction ?? null, lastPlayedAt: new Date().toISOString() },
            })));
          }
        }}
        onEnded={() => {
          if (repeat && audioRef.current) {
            audioRef.current.currentTime = 0;
            void audioRef.current.play();
          } else void next();
        }}
      />
    </PlayerContext.Provider>
  );
}

export function usePlayer() {
  const context = useContext(PlayerContext);
  if (!context) throw new Error("usePlayer must be used inside PlayerProvider");
  return context;
}

export { SPEEDS };
