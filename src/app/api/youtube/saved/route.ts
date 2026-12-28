import { NextResponse } from "next/server";

import { isJsonRequest, sameOrigin } from "@/lib/request-origin";
import {
  isYoutubeSaved,
  listSavedYoutube,
  readSavedYoutubeVisibility,
  saveYoutubeVideo,
  unsaveYoutubeVideo,
} from "@/lib/saved-youtube";
import { parseYoutubeVideo, youtubeVideoId } from "@/lib/youtube-link";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };
const MAX_BODY_BYTES = 2048;

function resolveId(body: Record<string, unknown>): string | null {
  if (typeof body.id === "string" && youtubeVideoId.test(body.id.trim())) {
    return body.id.trim();
  }
  if (typeof body.url === "string" && body.url.trim()) {
    const parsed = parseYoutubeVideo(body.url.trim());
    if (parsed && youtubeVideoId.test(parsed)) return parsed;
  }
  return null;
}

export async function GET() {
  const visible = await readSavedYoutubeVisibility();
  const items = visible ? await listSavedYoutube() : [];
  return NextResponse.json({ visible, items }, { headers: NO_STORE_HEADERS });
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403, headers: NO_STORE_HEADERS });
  }
  if (!isJsonRequest(request)) {
    return NextResponse.json({ error: "Expected JSON request" }, { status: 415, headers: NO_STORE_HEADERS });
  }

  const rawBody = await request.text();
  if (rawBody.length > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "Request body too large" }, { status: 413, headers: NO_STORE_HEADERS });
  }

  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400, headers: NO_STORE_HEADERS });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const visible = await readSavedYoutubeVisibility();
  if (!visible) {
    return NextResponse.json({ error: "Saved YouTube tab is disabled" }, { status: 403, headers: NO_STORE_HEADERS });
  }

  const action = body.action;
  try {
    if (action === "save") {
      const item = await saveYoutubeVideo({
        id: typeof body.id === "string" ? body.id : undefined,
        url: typeof body.url === "string" ? body.url : undefined,
        title: typeof body.title === "string" ? body.title : undefined,
        channel: typeof body.channel === "string" ? body.channel : undefined,
        thumbnail: typeof body.thumbnail === "string" ? body.thumbnail : undefined,
        publishedAt: typeof body.publishedAt === "string" ? body.publishedAt : undefined,
      });
      return NextResponse.json(
        { ok: true, saved: true, item, items: await listSavedYoutube() },
        { headers: NO_STORE_HEADERS },
      );
    }

    if (action === "unsave") {
      const id = resolveId(body);
      if (!id) {
        return NextResponse.json({ error: "Invalid YouTube video ID" }, { status: 400, headers: NO_STORE_HEADERS });
      }
      await unsaveYoutubeVideo(id);
      return NextResponse.json(
        { ok: true, saved: false, items: await listSavedYoutube() },
        { headers: NO_STORE_HEADERS },
      );
    }

    if (action === "toggle") {
      const id = resolveId(body);
      if (!id) {
        return NextResponse.json({ error: "Invalid YouTube video ID" }, { status: 400, headers: NO_STORE_HEADERS });
      }
      const exists = await isYoutubeSaved(id);
      if (exists) {
        await unsaveYoutubeVideo(id);
        return NextResponse.json(
          { ok: true, saved: false, items: await listSavedYoutube() },
          { headers: NO_STORE_HEADERS },
        );
      }
      const item = await saveYoutubeVideo({
        id,
        url: typeof body.url === "string" ? body.url : undefined,
        title: typeof body.title === "string" ? body.title : undefined,
        channel: typeof body.channel === "string" ? body.channel : undefined,
        thumbnail: typeof body.thumbnail === "string" ? body.thumbnail : undefined,
        publishedAt: typeof body.publishedAt === "string" ? body.publishedAt : undefined,
      });
      return NextResponse.json(
        { ok: true, saved: true, item, items: await listSavedYoutube() },
        { headers: NO_STORE_HEADERS },
      );
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400, headers: NO_STORE_HEADERS });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update saved YouTube videos";
    return NextResponse.json({ error: message }, { status: 400, headers: NO_STORE_HEADERS });
  }
}
