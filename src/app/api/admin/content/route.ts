import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { movePlaylistItem } from "@/lib/playlist-order";
import { NextResponse } from "next/server";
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
    return NextResponse.json(Object.fromEntries(entries));
  } catch (error) {
    const unauthorized = error instanceof Error && error.message === "UNAUTHORIZED";
    return NextResponse.json({ error: unauthorized ? "Unauthorized" : "Couldn’t load the content library." }, { status: unauthorized ? 401 : 503 });
  }
}

export async function POST(request: Request) {
  try {
    const admin = await requireAdmin();
    const input = contentRequestSchema.safeParse(await request.json().catch(() => null));
    if (!input.success) return NextResponse.json({ error: "Invalid content request." }, { status: 400 });
    const parsed = input.data;
    const firestore = getFirebaseAdmin().firestore;
    const collection = firestore.collection(collectionNames[parsed.entity]);
    const id = parsed.id;
    const audit = (entityId: string) => ({
      actorUid: admin.uid, actorEmail: admin.email, action: parsed.action, entity: parsed.entity,
      entityId, timestamp: FieldValue.serverTimestamp(),
    });

    if (parsed.action === "delete") {
      if (!id) return NextResponse.json({ error: "Missing id." }, { status: 400 });
      if (parsed.entity === "podcast") {
        const children = await firestore.collection("playlists").where("podcastId", "==", id).limit(1).get();
        if (!children.empty) return NextResponse.json({ error: "Move or delete this podcast's playlists first." }, { status: 409 });
      }
      if (parsed.entity === "playlist") {
        const children = await firestore.collection("episodes").where("playlistId", "==", id).limit(1).get();
        if (!children.empty) return NextResponse.json({ error: "Move or delete this playlist's episodes first." }, { status: 409 });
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
      return NextResponse.json({ ok: true, id });
    } else {
      const checked = entitySchemas[parsed.entity].safeParse(parsed.data ?? {});
      if (!checked.success) return NextResponse.json({ error: "Check the content fields and try again." }, { status: 400 });
      const validated = checked.data;
      if (parsed.action === "update" && !id) return NextResponse.json({ error: "Missing id." }, { status: 400 });
      const ref = id && parsed.action === "update" ? collection.doc(id) : collection.doc();
      const changes: Record<string, unknown> = { ...validated };
      if (parsed.entity === "episode") {
        const prior = parsed.action === "update" ? (await ref.get()).data() : undefined;
        if ("b2AudioKey" in validated && validated.b2AudioKey) {
          const key = validated.b2AudioKey;
          if (prior?.b2AudioKey !== key) {
            const stored = await checkB2Audio(key);
            changes.fileSize = stored.size;
            changes.format = stored.extension;
          }
          changes.audioUrl = b2AudioPath(ref.id, key);
          changes.cloudinaryPublicId = "";
        } else if (prior?.b2AudioKey) changes.b2AudioKey = FieldValue.delete();
      }
      const payload = { ...changes, updatedAt: FieldValue.serverTimestamp(), ...(parsed.action === "create" ? { createdAt: FieldValue.serverTimestamp() } : {}) };
      const batch = firestore.batch();
      if (parsed.action === "create") batch.create(ref, payload);
      else batch.update(ref, payload);
      batch.create(firestore.collection("adminAuditLogs").doc(), audit(ref.id));
      await batch.commit();
      return NextResponse.json({ ok: true, id: ref.id });
    }

  } catch (error) {
    if (error instanceof Error && error.message === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ error: "Couldn’t complete the content change. Refresh before trying again." }, { status: 503 });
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
    const body = reorderSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return NextResponse.json({ error: "Invalid order request." }, { status: 400 });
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
    if (outcome === "missing") return NextResponse.json({ error: "The episode is not in this playlist." }, { status: 404 });
    if (outcome === "limit") return NextResponse.json({ error: "This playlist is too large to reorder." }, { status: 409 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    const unauthorized = error instanceof Error && error.message === "UNAUTHORIZED";
    return NextResponse.json({ error: unauthorized ? "Unauthorized" : "Couldn't save the playlist order." }, { status: unauthorized ? 401 : 503 });
  }
}
