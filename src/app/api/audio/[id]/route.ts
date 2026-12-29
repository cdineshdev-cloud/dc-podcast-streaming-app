import { getAdminSession } from "@/lib/auth";
import { b2PlaybackUrl } from "@/lib/b2-audio";
import { getFirebaseAdmin } from "@/lib/firebase/admin";
import { audioKeyPattern, b2AudioPath } from "@/lib/b2-audio-format";

const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
const idPattern = /^[a-zA-Z0-9_-]{1,120}$/;

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const missing = () => new Response(null, { status: 404, headers });
  if (!idPattern.test(id)) return missing();
  try {
    const db = getFirebaseAdmin().firestore;
    const episode = (await db.collection("episodes").doc(id).get()).data();
    if (!episode || typeof episode.b2AudioKey !== "string" || !audioKeyPattern.test(episode.b2AudioKey) || typeof episode.playlistId !== "string" || !idPattern.test(episode.playlistId)) return missing();
    const isAdmin = Boolean(await getAdminSession());
    if (episode.status !== "published" && !isAdmin) return missing();
    const revision = new URL(request.url).searchParams.get("v");
    if (revision && `/api/audio/${id}?v=${revision}` !== b2AudioPath(id, episode.b2AudioKey)) return missing();
    const playlist = await db.collection("playlists").doc(episode.playlistId).get();
    if (playlist.get("status") !== "published" && !isAdmin) return missing();
    return new Response(null, { status: 307, headers: { ...headers, Location: await b2PlaybackUrl(episode.b2AudioKey) } });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
