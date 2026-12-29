export type PublicationStatus = "draft" | "published";

export interface Category {
  id: string;
  name: string;
  description: string;
  order: number;
  status: PublicationStatus;
}

export interface Podcast {
  id: string;
  categoryId: string;
  title: string;
  description: string;
  coverUrl?: string;
  accent: string;
  playlistCount: number;
  episodeCount: number;
  order: number;
  status: PublicationStatus;
}

export type PlaylistAvailability = "online-offline" | "online-only" | "offline-only";

export interface Playlist {
  availability?: PlaylistAvailability;
  id: string;
  podcastId: string;
  categoryId?: string;
  title: string;
  description: string;
  coverUrl?: string;
  playlistDate?: string;
  accent: string;
  episodeCount: number;
  order: number;
  status: PublicationStatus;
}

export interface Episode {
  id: string;
  podcastId: string;
  playlistId: string;
  playlistAvailability?: PlaylistAvailability; // listener presentation only
  playlistTitle?: string; // listener presentation only
  title: string;
  description: string;
  audioUrl: string;
  youtubeVideoId?: string;
  cloudinaryPublicId?: string;
  b2AudioKey?: string;
  coverUrl?: string;
  duration: number;
  fileSize?: number;
  format?: string;
  episodeNumber: number;
  order: number;
  publishedAt: string;
  status: PublicationStatus;
}

export interface Catalog {
  categories: Category[];
  podcasts: Podcast[];
  playlists: Playlist[];
  episodes: Episode[];
}

export type Reaction = "like" | "dislike" | null;

export interface ListenerEpisodeState {
  episodeId: string;
  progress: number;
  completed: boolean;
  reaction: Reaction;
  lastPlayedAt: string;
}

export interface DownloadRecord {
  episodeId: string;
  audioUrl: string;
  title: string;
  downloadedAt: string;
  size: number;
  status: "complete";
}

export interface OfflinePlaylist {
  id: string;
  title: string;
  tracks: Array<Pick<Episode, "id" | "title" | "audioUrl" | "duration">>;
}

export type PublicView =
  | { type: "home" }
  | { type: "search" }
  | { type: "library" }
  | { type: "downloads" }
  | { type: "offlinePlaylist"; playlistId: string }
  | { type: "podcast"; podcastId: string }
  | { type: "playlist"; playlistId: string };

