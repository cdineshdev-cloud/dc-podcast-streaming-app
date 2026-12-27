import { NextResponse } from "next/server";
import { readYoutubeVisibility } from "@/lib/youtube-visibility";
import { checkYoutubeVideo, searchYoutube, latestFeaturedYoutube, youtubeConfig, YoutubeRequestError } from "@/lib/youtube-data";
import { isJsonRequest, sameOrigin } from "@/lib/request-origin";
import { youtubeVideoId } from "@/lib/youtube-link";
const json = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
export async function GET() {
  try {
    const visible = await readYoutubeVisibility(), config = visible ? youtubeConfig() : null;
    return json({ visible, available: Boolean(config), ...(config ? { contact: config.contact } : {}) });
  } catch { return json({ visible: false, available: false }, 503); }
}
async function smallJson(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) return null;
  let size = 0, text = "";
  const decoder = new TextDecoder();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 1024) { await reader.cancel(); return null; }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch { return null; }
  finally { reader.releaseLock(); }
}
export async function POST(request: Request) {
  if (!sameOrigin(request) || !isJsonRequest(request)) return json({ error: "Invalid YouTube request." }, 403);
  try {
    // Enforce setting on the server for every search/lookup, not only the UI.
    if (!await readYoutubeVisibility()) return json({ error: "YouTube is disabled." }, 404);
    const config = youtubeConfig();
    if (!config) return json({ error: "YouTube metadata is not configured." }, 503);
    const body = await smallJson(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Invalid YouTube request." }, 400);
    const p = body as Record<string, unknown>;
    if (Object.keys(p).length !== 2) return json({ error: "Invalid YouTube request." }, 400);
    if (p.action === "recommendations" && p.query === "featured") { const results = await latestFeaturedYoutube(config.key); return await readYoutubeVisibility() ? json({results}) : json({error:"YouTube is disabled."},404); }
    if ((p.action === "search" || p.action === "shorts" || p.action === "searchHindi") && typeof p.query === "string") { const results = await searchYoutube(p.query, config.key, p.action === "shorts", p.action === "searchHindi"); return await readYoutubeVisibility() ? json({ results }) : json({ error: "YouTube is disabled." }, 404); }
    if (p.action === "lookup" && typeof p.id === "string" && youtubeVideoId.test(p.id)) { const result = await checkYoutubeVideo(p.id, config.key); return await readYoutubeVisibility() ? json({id:result.id,title:result.title,approved:result.approved}) : json({ error: "YouTube is disabled." }, 404); }
    return json({ error: "Invalid YouTube request." }, 400);
  } catch (error) {
    return error instanceof YoutubeRequestError ? json({ error: error.message }, error.status) : json({ error: "YouTube metadata is unavailable." }, 503);
  }
}


