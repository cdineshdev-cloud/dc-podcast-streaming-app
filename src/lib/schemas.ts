import { z } from "zod";
import { audioKeyPattern } from "./b2-audio-format";
import { youtubeVideoId } from "./youtube-link";

const status = z.enum(["draft", "published"]);
const safeText = z.string().trim().min(1).max(500);
const safeId = z.string().trim().min(1).max(120).regex(/^[a-zA-Z0-9_-]+$/);

export const categorySchema = z.object({
  name: safeText.max(100), description: safeText, order: z.number().int().min(0).max(10000), status,
});

export const podcastSchema = z.object({
  categoryId: safeId, title: safeText.max(140), description: safeText,
  coverUrl: z.url().optional().or(z.literal("")), accent: z.string().max(140).default("linear-gradient(135deg,#22c55e,#064e3b)"),
  playlistCount: z.number().int().min(0).default(0), episodeCount: z.number().int().min(0).default(0),
  order: z.number().int().min(0).max(10000), status,
});

export const playlistSchema = z.object({
  availability: z.enum(["online-offline", "online-only", "offline-only"]).optional(),
  categoryId: safeId.optional().or(z.literal("")),
  podcastId: safeId, title: safeText.max(140), description: safeText,
  coverUrl: z.url().optional().or(z.literal("")), accent: z.string().max(140).default("linear-gradient(135deg,#06b6d4,#164e63)"),
  playlistDate: z.iso.date().or(z.literal("")).optional(),
  episodeCount: z.number().int().min(0).default(0), order: z.number().int().min(0).max(10000), status,
});

export const episodeSchema = z.object({
  podcastId: safeId, playlistId: safeId, title: safeText.max(180), description: safeText,
  youtubeVideoId: z.string().regex(youtubeVideoId).optional(), audioUrl: z.literal("").or(z.url()).or(z.string().regex(/^\/api\/audio\/[a-zA-Z0-9_-]{1,120}(?:\?v=[0-9a-f-]{36})?$/)), b2AudioKey: z.string().regex(audioKeyPattern).optional(), cloudinaryPublicId: z.string().trim().max(300).optional(), coverUrl: z.url().optional().or(z.literal("")),
  duration: z.number().nonnegative(), fileSize: z.number().int().nonnegative().optional(), format: z.string().max(20).optional(),
  episodeNumber: z.number().int().positive(), order: z.number().int().min(0).max(10000), publishedAt: z.iso.datetime(), status,
}).refine((episode) => episode.youtubeVideoId ? !episode.audioUrl && !episode.b2AudioKey && !episode.cloudinaryPublicId : !!episode.audioUrl && !!episode.b2AudioKey === episode.audioUrl.startsWith("/api/audio/") && !/^(https?:\/\/)(?:(?:www\.|m\.|music\.)?youtube\.com|youtu\.be)(?:[/:?]|$)/i.test(episode.audioUrl), { message: "Media source is invalid.", path: ["audioUrl"] });

export const entitySchemas = { category: categorySchema, podcast: podcastSchema, playlist: playlistSchema, episode: episodeSchema } as const;
export type EntityType = keyof typeof entitySchemas;

export const contentRequestSchema = z.object({
  action: z.enum(["create", "update", "delete"]),
  entity: z.enum(["category", "podcast", "playlist", "episode"]),
  id: safeId.optional(),
  data: z.record(z.string(), z.unknown()).optional(),
});

