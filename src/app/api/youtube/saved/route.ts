import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/auth";
import { listSavedYoutube, readSavedYoutubeVisibility, resolveYoutubeMetadata } from "@/lib/saved-youtube";
import { parseYoutubeVideo } from "@/lib/youtube-link";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const meta = new URL(request.url).searchParams.get("meta");
  if (meta !== null) {
    const id = parseYoutubeVideo(meta);
    if (!id) {
      return NextResponse.json({ error: "Invalid YouTube link" }, { status: 400, headers: NO_STORE_HEADERS });
    }
    const item = await resolveYoutubeMetadata(id);
    return NextResponse.json({ item }, { headers: NO_STORE_HEADERS });
  }

  const [visible, admin] = await Promise.all([
    readSavedYoutubeVisibility(),
    getAdminSession(),
  ]);
  const isAdmin = Boolean(admin);
  const items = visible || isAdmin ? await listSavedYoutube() : [];
  return NextResponse.json({ visible, items, isAdmin }, { headers: NO_STORE_HEADERS });
} 
