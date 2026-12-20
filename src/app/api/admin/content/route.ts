import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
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
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
}

export async function POST(request: Request) {
  try {
    const admin = await requireAdmin();
    const parsed = contentRequestSchema.parse(await request.json());
    const firestore = getFirebaseAdmin().firestore;
    const collection = firestore.collection(collectionNames[parsed.entity]);
    const id = parsed.id;
    let resultId = id;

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
        const publicId = snapshot.data()?.cloudinaryPublicId as string | undefined;
        if (publicId?.startsWith("dc-podcast-studio/")) await getCloudinary().uploader.destroy(publicId, { resource_type: "video", invalidate: true });
      }
      await collection.doc(id).delete();
    } else {
      const validated = entitySchemas[parsed.entity].parse(parsed.data ?? {});
      const payload = { ...validated, updatedAt: FieldValue.serverTimestamp(), ...(parsed.action === "create" ? { createdAt: FieldValue.serverTimestamp() } : {}) };
      if (parsed.action === "create") {
        const ref = await collection.add(payload);
        resultId = ref.id;
      } else {
        if (!id) return NextResponse.json({ error: "Missing id." }, { status: 400 });
        await collection.doc(id).update(payload);
      }
    }

    await firestore.collection("adminAuditLogs").add({ actorUid: admin.uid, actorEmail: admin.email, action: parsed.action, entity: parsed.entity, entityId: resultId, timestamp: FieldValue.serverTimestamp() });
    return NextResponse.json({ ok: true, id: resultId });
  } catch (error) {
    if (error instanceof Error && error.message === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid request." }, { status: 400 });
  }
}
