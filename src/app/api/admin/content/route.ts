import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { movePlaylistItem } from "@/lib/playlist-order";
import { adminJson, adminMutationError } from "@/lib/admin-response";
import { requireAdmin } from "@/lib/auth";
import { b2AudioPath } from "@/lib/b2-audio-format";
import { checkB2Audio, removeB2Audio } from "@/lib/b2-audio";
import { getCloudinary } from "@/lib/cloudinary";
import { getFirebaseAdmin } from "@/lib/firebase/admin";
import { contentRequestSchema, entitySchemas, type EntityType } from "@/lib/schemas";

const collectionNames: Record<EntityType, string> = { category: "categories", podcast: "podcasts", playlist: "playlists", episode: "episodes" };

function serialize(value: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, item && typeof item === "object" && "toDate" in item ? (item as { toDate: () => Date }).toDate().toISOString() : item]));
}

export async function GET() {
  try {
    await requireAdmin();
    const firestore = getFirebaseAdmin().firestore;
    const entries = await Promise.all((Object.entries(collectionNames) as Array<[EntityType, string]>).map(async ([entity, name]) => {
      const snapshot = await firestore.collection(name).orderBy("order", "asc").get();
      return [entity, snapshot.docs.map((doc) => ({ id: doc.id, ...serialize(doc.data()) }))];
    }));
    return adminJson(Object.fromEntries(entries));
  } catch (error) {
    const unauthorized = error instanceof Error && error.message === "UNAUTHORIZED";
    return adminJson({ error: unauthorized ? "Unauthorized" : "Couldn’t load the content library." }, unauthorized ? 401 : 503);
  }
}

export async function POST(request: Request) {
  try {
    const admin = await requireAdmin();
    const invalid = adminMutationError(request);
    if (invalid) return invalid;
    const input = contentRequestSchema.safeParse(await request.json().catch(() => null));
    if (!input.success) return adminJson({ error: "Invalid content request." }, 400);
    const parsed = input.data;
    const firestore = getFirebaseAdmin().firestore;
    const collection = firestore.collection(collectionNames[parsed.entity]);
    const id = parsed.id;
    const audit = (entityId: string) => ({
      actorUid: admin.uid, actorEmail: admin.email, action: parsed.action, entity: parsed.entity,
      entityId, timestamp: FieldValue.serverTimestamp(),
    });

    if (parsed.action === "delete") {
      if (!id) return adminJson({ error: "Missing id." }, 400);
      if (parsed.entity === "podcast") {
        const children = await firestore.collection("playlists").where("podcastId", "==", id).limit(1).get();
        if (!children.empty) return adminJson({ error: "Move or delete this podcast's playlists first." }, 409);
      }
      if (parsed.entity === "playlist") {
        const children = await firestore.collection("episodes").where("playlistId", "==", id).limit(1).get();
        if (!children.empty) return adminJson({ error: "Move or delete this playlist's episodes first." }, 409);
      }
      if (parsed.entity === "episode") {
        const snapshot = await collection.doc(id).get();
        const old = snapshot.data();
        const publicId = old?.cloudinaryPublicId as string | undefined;
        if (typeof old?.b2AudioKey === "string") await removeB2Audio(old.b2AudioKey);
        else if (publicId?.startsWith("dc-podcast-studio/")) await getCloudinary().uploader.destroy(publicId, { resource_type: "video", invalidate: true });
      }
      await collection.doc(id).delete();
      // Storage and Firestore can't be committed together. A late audit failure must not imply deletion failed.
      await firestore.collection("adminAuditLogs").add(audit(id)).catch(() => {
        console.warn("Pod admin delete completed; audit entry unavailable.");
      });
      return adminJson({ ok: true, id });
    } else {
      const checked = entitySchemas[parsed.entity].safeParse(parsed.data ?? {});
      if (!checked.success) return adminJson({ error: "Check the content fields and try again." }, 400);
      const validated = checked.data;
      if (parsed.action === "update" && !id) return adminJson({ error: "Missing id." }, 400);
      const ref = id && parsed.action === "update" ? collection.doc(id) : collection.doc();
      const changes: Record<string, unknown> = { ...validated };
      // Old clients can omit availability; updates must not silently reopen downloads.
      if (parsed.entity === "playlist" && parsed.action === "create" && !changes.availability) changes.availability = "online-offline";
      if (parsed.entity === "episode") {
        const prior = parsed.action === "update" ? (await ref.get()).data() : undefined;
        if ("youtubeVideoId" in validated && validated.youtubeVideoId) {
          if (prior?.youtubeVideoId !== validated.youtubeVideoId || validated.status === "published" && prior?.status !== "published") {
            const {checkYoutubeVideo,youtubeConfig} = await import("@/lib/youtube-data");
            const config = youtubeConfig();
            if (!config) return adminJson({ error: "YouTube is not configured. Keep the uploaded ID and complete setup before saving." }, 409);
            const video = await checkYoutubeVideo(validated.youtubeVideoId, config.key).catch(() => null);
            if (!video?.approved || !video.unlisted) return adminJson({ error: "YouTube has not confirmed an embeddable Unlisted video yet. Wait for processing and retry Save; do not re-upload." }, 409);
          }
          changes.audioUrl = "";
          changes.cloudinaryPublicId = "";
          if (prior?.b2AudioKey) changes.b2AudioKey = FieldValue.delete();
        } else if ("b2AudioKey" in validated && validated.b2AudioKey) {
          if (prior?.youtubeVideoId) changes.youtubeVideoId = FieldValue.delete();
          const key = validated.b2AudioKey;
          if (prior?.b2AudioKey !== key) {
            const stored = await checkB2Audio(key);
            changes.fileSize = stored.size;
            changes.format = stored.extension;
          }
          changes.audioUrl = b2AudioPath(ref.id, key);
          changes.cloudinaryPublicId = "";
        } else {
          if (prior?.b2AudioKey) changes.b2AudioKey = FieldValue.delete();
          if (prior?.youtubeVideoId) changes.youtubeVideoId = FieldValue.delete();
        }
      }
      const payload = { ...changes, updatedAt: FieldValue.serverTimestamp(), ...(parsed.action === "create" ? { createdAt: FieldValue.serverTimestamp() } : {}) };
      const batch = firestore.batch();
      if (parsed.action === "create") batch.create(ref, payload);
      else batch.update(ref, payload);
      batch.create(firestore.collection("adminAuditLogs").doc(), audit(ref.id));
      await batch.commit();
      return adminJson({ ok: true, id: ref.id });
    }

  } catch (error) {
    if (error instanceof Error && error.message === "UNAUTHORIZED") return adminJson({ error: "Unauthorized" }, 401);
    return adminJson({ error: "Couldn’t complete the content change. Refresh before trying again." }, 503);
  }
}


const reorderSchema = z.object({
  playlistId: z.string().regex(/^[a-zA-Z0-9_-]{1,120}$/),
  episodeId: z.string().regex(/^[a-zA-Z0-9_-]{1,120}$/),
  direction: z.enum(["up", "down"]),
});

export async function PATCH(request: Request) {
  try {
    await requireAdmin();
    const invalid = adminMutationError(request);
    if (invalid) return invalid;
    const body = reorderSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return adminJson({ error: "Invalid order request." }, 400);
    const { playlistId, episodeId, direction } = body.data;
    const firestore = getFirebaseAdmin().firestore;
    const episodes = firestore.collection("episodes");
    const outcome = await firestore.runTransaction(async (transaction) => {
      // One playlist only, with all order changes committed together.
      const snapshot = await transaction.get(episodes.where("playlistId", "==", playlistId).limit(451));
      if (snapshot.size > 450) return "limit";
      if (!snapshot.docs.some((doc) => doc.id === episodeId)) return "missing";
      const changes = movePlaylistItem(snapshot.docs.map((doc) => ({ id: doc.id, order: Number(doc.get("order")) || 0 })), episodeId, direction);
      for (const change of changes) transaction.update(episodes.doc(change.id), { order: change.order, updatedAt: FieldValue.serverTimestamp() });
      return "ok";
    });
    if (outcome === "missing") return adminJson({ error: "The episode is not in this playlist." }, 404);
    if (outcome === "limit") return adminJson({ error: "This playlist is too large to reorder." }, 409);
    return adminJson({ ok: true });
  } catch (error) {
    const unauthorized = error instanceof Error && error.message === "UNAUTHORIZED";
    return adminJson({ error: unauthorized ? "Unauthorized" : "Couldn't save the playlist order." }, unauthorized ? 401 : 503);
  }
}

