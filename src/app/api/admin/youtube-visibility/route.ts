import { requireAdmin } from "@/lib/auth";
import { adminJson, adminMutationError } from "@/lib/admin-response";
import { readYoutubeVisibility, writeYoutubeVisibility } from "@/lib/youtube-visibility";
function failed(error: unknown) {
  return error instanceof Error && error.message === "UNAUTHORIZED" ? adminJson({ error: "Unauthorized" }, 401) : adminJson({ error: "Could not verify the YouTube setting. Refresh before retrying." }, 503);
}
export async function GET() {
  try { await requireAdmin(); return adminJson({ visible: await readYoutubeVisibility() }); }
  catch (error) { return failed(error); }
}
export async function POST(request: Request) {
  try {
    await requireAdmin();
    const invalid = adminMutationError(request);
    if (invalid) return invalid;
    const length = Number(request.headers.get("content-length"));
    if (Number.isFinite(length) && length > 128) return adminJson({ error: "Invalid setting." }, 400);
    const reader = request.body?.getReader();
    if (!reader) return adminJson({ error: "Invalid setting." }, 400);
    let body: unknown;
    try {
      let size = 0, raw = "";
      const decoder = new TextDecoder();
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 128) { await reader.cancel(); return adminJson({ error: "Invalid setting." }, 400); }
        raw += decoder.decode(value, { stream: true });
      }
      body = JSON.parse(raw + decoder.decode());
    } catch { return adminJson({ error: "Invalid setting." }, 400); }
    finally { reader.releaseLock(); }
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length !== 1 || !("visible" in body) || typeof body.visible !== "boolean") return adminJson({ error: "Invalid setting." }, 400);
    await writeYoutubeVisibility(body.visible);
    return adminJson({ visible: body.visible });
  } catch (error) { return failed(error); }
}
