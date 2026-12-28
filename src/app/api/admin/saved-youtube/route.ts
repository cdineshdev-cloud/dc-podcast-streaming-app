import { adminJson, adminMutationError } from "@/lib/admin-response";
import { requireAdmin } from "@/lib/auth";
import {
  listSavedYoutube,
  readSavedYoutubeVisibility,
  saveYoutubeVideo,
  unsaveYoutubeVideo,
  writeSavedYoutubeVisibility,
} from "@/lib/saved-youtube";

function failed(error: unknown) {
  return error instanceof Error && error.message === "UNAUTHORIZED"
    ? adminJson({ error: "Unauthorized" }, 401)
    : adminJson({ error: "Failed to update saved YouTube settings" }, 500);
}

export async function GET() {
  try {
    await requireAdmin();
    return adminJson({
      visible: await readSavedYoutubeVisibility(),
      items: await listSavedYoutube(),
    });
  } catch (error) {
    return failed(error);
  }
}

export async function POST(request: Request) {
  try {
    await requireAdmin();
  } catch (error) {
    return failed(error);
  }

  const invalid = adminMutationError(request);
  if (invalid) return invalid;

  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return adminJson({ error: "Invalid JSON body" }, 400);
    }

    if (typeof body.visible === "boolean") {
      await writeSavedYoutubeVisibility(body.visible);
      return adminJson({ visible: body.visible });
    }

    if (body.action === "add") {
      const url = typeof body.url === "string" ? body.url.trim() : "";
      if (!url) {
        return adminJson({ error: "YouTube URL is required" }, 400);
      }
      const title = typeof body.title === "string" && body.title.trim() ? body.title.trim() : undefined;
      const channel = typeof body.channel === "string" && body.channel.trim() ? body.channel.trim() : undefined;
      const item = await saveYoutubeVideo({ url, title, channel });
      return adminJson({ ok: true, item, items: await listSavedYoutube() });
    }

    if (body.action === "remove") {
      const id = typeof body.id === "string" ? body.id.trim() : "";
      if (!id) {
        return adminJson({ error: "Video ID is required" }, 400);
      }
      await unsaveYoutubeVideo(id);
      return adminJson({ ok: true, items: await listSavedYoutube() });
    }

    return adminJson({ error: "Unknown action" }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update saved YouTube settings";
    return adminJson({ error: message }, 400);
  }
}
