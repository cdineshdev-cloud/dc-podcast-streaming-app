import "server-only";
import { createHash } from "node:crypto";
import { youtubeVideoId, youtubeThumbnail, type YoutubeResult } from "./youtube-link";

const quota = { search: { minute: 0, count: 0, day: "", daily: 0 }, lookup: { minute: 0, count: 0, day: "", daily: 0 }, recommendations: { minute: 0, count: 0, day: "", daily: 0 } };
const cache = new Map<string, { expiry: number; results: YoutubeResult[] }>();
export class YoutubeRequestError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}
export function youtubeConfig() {
  const key = process.env.YOUTUBE_DATA_API_KEY?.trim();
  const contact = process.env.YOUTUBE_PRIVACY_CONTACT?.trim();
  // Public contact is explicitly designated for this feature, never inferred.
  return key && contact && /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,189}\.[A-Za-z]{2,24}$/.test(contact) ? { key, contact } : null;
}
function consumeBudget(kind: "search" | "lookup" | "recommendations", now = Date.now()) {
  const q = quota[kind], minute = Math.floor(now / 60_000);
  // Google quota resets at midnight Pacific time. This is a per-instance
  // additional limit, not an account-wide counter; Google's quota is authoritative.
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(now);
  if (q.minute !== minute) { q.minute = minute; q.count = 0; }
  if (q.day !== day) { q.day = day; q.daily = 0; }
  if (q.count >= (kind === "search" ? 4 : kind === "recommendations" ? 2 : 12) || q.daily >= (kind === "search" ? 80 : kind === "recommendations" ? 72 : 500)) {
    throw new YoutubeRequestError(429, "YouTube request limit reached. Try later.");
  }
  q.count++; q.daily++;
}
function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
const safeText = (value: unknown, max: number) => typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").slice(0, max) : "";
function result(id: unknown, data: unknown): YoutubeResult | null {
  const info = object(data);
  if (typeof id !== "string" || !youtubeVideoId.test(id)) return null;
  const title = safeText(info.title, 300), channel = safeText(info.channelTitle, 180);
  const thumbnail = youtubeThumbnail(object(object(info.thumbnails).medium).url, id);
  const publishedAt=typeof info.publishedAt==="string" && Number.isFinite(Date.parse(info.publishedAt))?info.publishedAt:undefined;
  return title ? { id, title, channel, ...(thumbnail ? { thumbnail } : {}), ...(publishedAt?{publishedAt}:{}) } : null;
}
async function dataRequest(path: "search" | "videos" | "channels" | "playlistItems", params: Record<string, string>, key: string, limit=12): Promise<Record<string, unknown>[]> {
  // Fixed HTTPS API endpoint, no arbitrary URL, no OAuth or user credentials.
  const url = new URL("https://www.googleapis.com/youtube/v3/" + path);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  try {
    const response = await fetch(url, { headers: { "X-Goog-Api-Key": key }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new YoutubeRequestError(response.status === 429 || response.status === 403 ? 429 : 503, "YouTube metadata is unavailable. Try later.");
    const data = object(await response.json());
    if (!Array.isArray(data.items)) throw new YoutubeRequestError(503, "YouTube metadata is unavailable.");
    return data.items.slice(0, limit).map(object);
  } catch (error) {
    if (error instanceof YoutubeRequestError) throw error;
    throw new YoutubeRequestError(503, "YouTube metadata is unavailable. Open on YouTube instead.");
  }
}
export async function searchYoutube(query: string, key: string, short=false): Promise<YoutubeResult[]> {
  const now = Date.now(), q = query.trim();
  if (q.length < 2 || q.length > 100) throw new YoutubeRequestError(400, "Enter 2–100 characters.");
  // Short memory-only cache avoids duplicate paid/quota-consuming requests.
  for (const [name, entry] of cache) if (entry.expiry <= now) cache.delete(name);
  const cacheKey = createHash("sha256").update((short?"short:":"search:")+q).digest("hex");
  const cached = cache.get(cacheKey);
  if (cached) return cached.results;
  consumeBudget("search", now);
  const items = await dataRequest("search", {
    part: "snippet", type: "video", q, maxResults: "12", safeSearch: "strict", ...(short?{videoDuration:"short"}:{}),
    fields: "items(id/videoId,snippet/title,snippet/channelTitle,snippet/thumbnails/medium/url,snippet/publishedAt)",
  }, key);
  const results = items.map(item => result(object(item.id).videoId, item.snippet)).filter((x): x is YoutubeResult => x !== null);
  if (cache.size >= 32) cache.delete(cache.keys().next().value!);
  const expiry = now + 30_000;
  cache.set(cacheKey, { expiry, results });
  const cleanup = setTimeout(() => { if (cache.get(cacheKey)?.expiry === expiry) cache.delete(cacheKey); }, 30_000);
  cleanup.unref();
  return results;
}
export async function checkYoutubeVideo(id: string, key: string) {
  if (!youtubeVideoId.test(id)) throw new YoutubeRequestError(400, "Invalid video identifier.");
  // A fresh status lookup for every explicit Watch request; never use search
  // results or a prior cached status as authority for creating an iframe.
  consumeBudget("lookup");
  const items = await dataRequest("videos", { part: "snippet,status", id, fields: "items(id,snippet/title,snippet/channelTitle,status/embeddable,status/madeForKids,status/privacyStatus)" }, key);
  const item = items.find(value => value.id === id);
  const metadata = item && result(item.id, item.snippet);
  const status = object(item?.status);
  return { id, title: metadata?.title ?? "YouTube video", approved: Boolean(metadata && status.embeddable === true && status.madeForKids === false && (status.privacyStatus === "public" || status.privacyStatus === "unlisted")) };
}



// Verified official creator channels. Use low-quota uploads lists instead of
// expensive keyword searches or scraping private feeds, then verify metadata.
const creators = ["UCvOKCA1sZ10NTd2BPGQKmfg", "UCzwCEE_PchiBULMnAJqhGVg", "UCGq-a57w-aPwyi3pW7XLiHw"];
let featuredCache: {expiry:number;results:YoutubeResult[]} | null=null;
let featuredInFlight: Promise<YoutubeResult[]> | null=null;
function durationSeconds(value: unknown) {
  if(typeof value!=="string")return 0;
  const m=/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(value);
  return m?Number(m[1]??0)*3600+Number(m[2]??0)*60+Number(m[3]??0):0;
}
export async function latestFeaturedYoutube(key:string):Promise<YoutubeResult[]> {
  if(featuredCache && featuredCache.expiry>Date.now())return featuredCache.results;
  if(featuredInFlight)return featuredInFlight;
  consumeBudget("recommendations");
  featuredInFlight=(async()=>{
    const channels=await dataRequest("channels",{part:"contentDetails",id:creators.join(","),fields:"items(id,contentDetails/relatedPlaylists/uploads)"},key,3);
    const lists=await Promise.allSettled(creators.map(async id=>{
      const channel=channels.find(item=>item.id===id);
      const playlist=object(object(channel?.contentDetails).relatedPlaylists).uploads;
      if(typeof playlist!=="string"||!/^UU[A-Za-z0-9_-]{22}$/.test(playlist))return [];
      const items=await dataRequest("playlistItems",{part:"contentDetails",playlistId:playlist,maxResults:"24",fields:"items(contentDetails/videoId)"},key,24);
      return items.map(item=>object(item.contentDetails).videoId).filter((id):id is string=>typeof id==="string"&&youtubeVideoId.test(id));
    }));
    const ids=[...new Set(lists.flatMap(x=>x.status==="fulfilled"?x.value:[]))].slice(0,72);
    const batches=[ids.slice(0,50),ids.slice(50)].filter(batch=>batch.length);
    const videoBatches=await Promise.allSettled(batches.map(batch=>dataRequest("videos",{part:"snippet,status,contentDetails",id:batch.join(","),fields:"items(id,snippet/title,snippet/channelTitle,snippet/channelId,snippet/publishedAt,snippet/thumbnails/medium/url,status/embeddable,status/madeForKids,status/privacyStatus,contentDetails/duration)"},key,50)));
    const items=videoBatches.flatMap(batch=>batch.status==="fulfilled"?batch.value:[]);
    const grouped=creators.map(channelId=>items.filter(item=>{
      const info=object(item.snippet), status=object(item.status);
      return typeof item.id==="string"&&ids.includes(item.id)&&info.channelId===channelId&&status.privacyStatus==="public"&&status.embeddable===true&&status.madeForKids===false&&durationSeconds(object(item.contentDetails).duration)>=600;
    }).map(item=>result(item.id,item.snippet)).filter((x):x is YoutubeResult=>x!==null).sort((a,b)=>(Date.parse(b.publishedAt??"")||0)-(Date.parse(a.publishedAt??"")||0)).slice(0,4));
    // An uploads playlist can be dominated by Shorts or omit a recent public
    // long-form episode. Recover any missing creator through the official
    // channel-scoped date-ordered search. Every Watch still needs fresh approval.
    await Promise.all(grouped.map(async (group,index)=>{
      if(group.length>0)return;
      try{
        consumeBudget("search");
        const channelId=creators[index];
        const candidates=await dataRequest("search",{part:"snippet",type:"video",channelId,order:"date",videoDuration:"long",safeSearch:"strict",maxResults:"8",fields:"items(id/videoId,snippet/title,snippet/channelTitle,snippet/channelId,snippet/publishedAt,snippet/thumbnails/medium/url)"},key,8);
        const matches=candidates.filter(item=>object(item.snippet).channelId===channelId).map(item=>result(object(item.id).videoId,item.snippet)).filter((x):x is YoutubeResult=>x!==null);
        grouped[index]=[...new Map([...group,...matches].map(item=>[item.id,item])).values()].sort((a,b)=>(Date.parse(b.publishedAt??"")||0)-(Date.parse(a.publishedAt??"")||0)).slice(0,4);
      }catch{/* Preserve available creators when a provider quota or lookup fails. */}
    }));
    // Interleave newest videos from each requested creator so one cannot dominate.
    const results:YoutubeResult[]=[];
    for(let i=0;i<4;i++)for(const group of grouped)if(group[i])results.push(group[i]);
    return results;
  })().then(results=>{featuredCache={expiry:Date.now()+10*60_000,results};return results;}).finally(()=>{featuredInFlight=null;});
  return featuredInFlight;
}
