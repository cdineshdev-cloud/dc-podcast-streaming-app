import { adminJson, adminMutationError } from "@/lib/admin-response";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { uploadToB2 } from "@/lib/b2-audio";

import { getCloudinary } from "@/lib/cloudinary";

const schema = z.object({ kind: z.enum(["audio", "image"]), filename: z.string().trim().min(1).max(180), size: z.number().int().positive().optional(), provider: z.enum(["b2", "cloudinary"]).optional() });
const windows = new Map<string, { count: number; reset: number }>();

export async function POST(request: Request) {
  try {
    const admin = await requireAdmin();
    const invalid = adminMutationError(request);
    if (invalid) return invalid;
    const now = Date.now();
    const current = windows.get(admin.uid);
    if (current && current.reset > now && current.count >= 30) return adminJson({ error: "Upload limit reached. Try again shortly." }, 429);
    windows.set(admin.uid, current && current.reset > now ? { ...current, count: current.count + 1 } : { count: 1, reset: now + 60_000 });
    const { kind, filename, provider } = schema.parse(await request.json());
    if (kind === "audio" && provider !== "cloudinary") {
      if (!uploadToB2()) return adminJson({ error: "Backblaze B2 audio is not enabled for this environment." }, 503);
      return adminJson({ provider: "b2-relay" });
    }
    const cloudinary = getCloudinary();
    const timestamp = Math.floor(Date.now() / 1000);
    const folder = kind === "audio" ? "dc-podcast-studio/audio" : "dc-podcast-studio/covers";
    const publicId = `${timestamp}-${filename.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 90)}`;
    const params = { timestamp, folder, public_id: publicId, overwrite: false, unique_filename: true };
    const signature = cloudinary.utils.api_sign_request(params, process.env.CLOUDINARY_API_SECRET!);
    return adminJson({ ...params, signature, cloudName: process.env.CLOUDINARY_CLOUD_NAME, apiKey: process.env.CLOUDINARY_API_KEY, resourceType: kind === "audio" ? "video" : "image" });
  } catch (error) {
    const status = error instanceof Error && error.message === "UNAUTHORIZED" ? 401 : 400;
    return adminJson({ error: status === 401 ? "Unauthorized" : "Could not prepare upload." }, status);
  }
}

