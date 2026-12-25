import { randomUUID } from "node:crypto";
import { adminJson as json, adminMutationError } from "@/lib/admin-response";
import { requireAdmin } from "@/lib/auth";
import { audioChunkBytes, audioChunkSize, relayMaxAudioBytes, validAudioJob } from "@/lib/b2-audio-chunks";
import { assembleB2Audio, cleanB2Blocks, saveB2Block, uploadToB2 } from "@/lib/b2-audio";
import { audioType } from "@/lib/b2-audio-format";
import { getFirebaseAdmin } from "@/lib/firebase/admin";

export const maxDuration = 60;
const maxAge = 20 * 60 * 1000;

export async function POST(req: Request) {
  try {
    const admin = await requireAdmin();
    const q = new URL(req.url).searchParams;
    // Only the start step parses JSON; chunks are binary, finish/cancel
    // have no request body. Every step uses the same exact-origin gate.
    const invalid = adminMutationError(req, q.get("action") === "start");
    if (invalid) return invalid;
    if (!uploadToB2()) return json({ error: "Backblaze audio is not enabled." }, 503);
    const jobs = getFirebaseAdmin().firestore.collection("podAudioUploadJobs");
    const action = q.get("action");
    if (action === "start") {
      const { filename, size } = await req.json();
      const format = typeof filename === "string" && filename.length <= 180 ? audioType(filename) : null;
      if (!format || !Number.isSafeInteger(size) || size < 1 || size > relayMaxAudioBytes) return json({ error: "Choose a supported audio file up to 24 MB." }, 400);
      const id = randomUUID(), key = `pod/audio/${id}.${format.extension}`;
      await jobs.doc(id).create({ owner: admin.uid, key, size, expires: Date.now() + maxAge, versions: {} });
      return json({ job: id, chunkBytes: audioChunkBytes });
    }
    const id = q.get("job") ?? "";
    if (!validAudioJob(id)) return json({ error: "Invalid audio upload." }, 400);
    const ref = jobs.doc(id), job = (await ref.get()).data();
    if (!job || job.owner !== admin.uid || job.expires < Date.now()) return json({ error: "Audio upload expired. Start again." }, 404);
    if (action === "chunk") {
      const raw = q.get("part") ?? "";
      const index = /^\d{1,2}$/.test(raw) ? Number(raw) : -1;
      const size = audioChunkSize(job.size, index);
      if (!size || Number(req.headers.get("content-length")) !== size) return json({ error: "Invalid upload block." }, 400);
      if (job.versions[index]) return json({ ok: true });
      const bytes = new Uint8Array(await req.arrayBuffer());
      if (bytes.length !== size) return json({ error: "Audio block is incomplete." }, 400);
      const version = await saveB2Block(id, index, bytes);
      await ref.update({ [`versions.${index}`]: version });
      return json({ ok: true });
    }
    const blocks = Object.entries(job.versions as Record<string, string>).map(([index, version]) => ({ index: Number(index), version, size: audioChunkSize(job.size, Number(index)) })).sort((a, b) => a.index - b.index);
    if (action === "finish") {
      if (blocks.length !== Math.ceil(job.size / audioChunkBytes) || blocks.some((block, index) => block.index !== index || !block.size)) return json({ error: "Audio blocks are missing." }, 409);
      const format = await assembleB2Audio(id, job.key, job.size, blocks);
      if (await cleanB2Blocks(id, blocks)) await ref.delete();
      return json({ key: job.key, bytes: job.size, format: format.extension });
    }
    if (action === "cancel") {
      if (await cleanB2Blocks(id, blocks)) await ref.delete();
      return json({ ok: true });
    }
    return json({ error: "Unknown upload step." }, 400);
  } catch (error) {
    if (error instanceof Error && error.message === "UNAUTHORIZED") return json({ error: "Unauthorized." }, 401);
    return json({ error: "Backblaze audio upload did not finish. Try again." }, 502);
  }
}
