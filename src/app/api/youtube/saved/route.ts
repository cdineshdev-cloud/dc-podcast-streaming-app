import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/auth";
import { listSavedYoutube, readSavedYoutubeVisibility } from "@/lib/saved-youtube";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

export async function GET() {
  const [visible, admin] = await Promise.all([
    readSavedYoutubeVisibility(),
    getAdminSession(),
  ]);
  const isAdmin = Boolean(admin);
  const items = visible || isAdmin ? await listSavedYoutube() : [];
  return NextResponse.json({ visible, items, isAdmin }, { headers: NO_STORE_HEADERS });
} 
