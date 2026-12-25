import { adminJson, adminMutationError } from "@/lib/admin-response";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { getCloudinary } from "@/lib/cloudinary";

const schema = z.object({ publicId: z.string().min(1).max(300), kind: z.enum(["audio", "image"]) });

export async function POST(request: Request) {
  try {
    await requireAdmin();
    const invalid = adminMutationError(request);
    if (invalid) return invalid;
    const { publicId, kind } = schema.parse(await request.json());
    if (!publicId.startsWith("dc-podcast-studio/")) return adminJson({ error: "Asset is outside this application's folder." }, 403);
    const result = await getCloudinary().uploader.destroy(publicId, { resource_type: kind === "audio" ? "video" : "image", invalidate: true });
    return adminJson({ ok: result.result === "ok" || result.result === "not found" });
  } catch (error) {
    const status = error instanceof Error && error.message === "UNAUTHORIZED" ? 401 : 400;
    return adminJson({ error: status === 401 ? "Unauthorized" : "Unable to delete asset." }, status);
  }
}
