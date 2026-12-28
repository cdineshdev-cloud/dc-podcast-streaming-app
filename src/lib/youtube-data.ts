import "server-only";
import { createHash } from "node:crypto";
import { youtubeVideoId, youtubeThumbnail, hasHindiSearchIntent, type YoutubeResult } from "./youtube-link";

const quota = { search: { minute: 0, count: 0, day: "", daily: 0 }, lookup: { minute: 0, count: 0, day: "", daily: 0 }, recommendations: { minute: 0, count: 0, day: "", daily: 0 } };
const cache = new Map<string, { expiry: number; results: YoutubeResult[]; filtered?: Promise<YoutubeResult[]> }>();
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
const entities: Record<string,string> = {"&amp;":"&","&quot;":'"',"&apos;":"'","&#39;":"'","&lt;":"<","&gt;":">"};
const safeText = (value: unknown, max: number) => typeof value === "string" ? value.replace(/&(?:amp|quot|apos|#39|lt|gt);/g, entity=>entities[entity]??entity).replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").slice(0, max) : "";
function result(id: unknown, data: unknown): YoutubeResult | null {
  const info = object(data);
  if (typeof id !== "string" || !youtubeVideoId.test(id)) return null;
  const title = safeText(info.title, 300), channel = safeText(info.channelTitle, 180);
  const thumbnail = youtubeThumbnail(object(object(info.thumbnails).medium).url, id);
  const publishedAt=typeof info.publishedAt==="string" && Number.isFinite(Date.parse(info.publishedAt))?info.publishedAt:undefined;
  return title ? { id, title, channel, ...(thumbnail ? { thumbnail } : {}), ...(publishedAt?{publishedAt}:{}) } : null;
}
async function dataRequest(path: "search" | "videos", params: Record<string, string>, key: string, limit=12): Promise<Record<string, unknown>[]> {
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
// Search relevance is only a ranking hint: it is NOT evidence of spoken language.
// videos.list supplies uploader-declared defaultAudioLanguage, whereas
// defaultLanguage describes the title/description. Unknown audio fails closed.
type AudioLanguage = "en" | "ta" | "hi";
type VerifiedVideo = { item: YoutubeResult; language: AudioLanguage; viewCount?: number };
function metadataLanguage(value: unknown): string | null {
  if (typeof value !== "string" || value !== value.trim() || value.length > 35) return null;
  try { return new Intl.Locale(value).language; } catch { return null; }
}
function verifiedLanguage(snippet: unknown, allowHindi: boolean): AudioLanguage | null {
  const info = object(snippet), audio = metadataLanguage(info.defaultAudioLanguage);
  const supported = (value: string | null): value is AudioLanguage => value === "en" || value === "ta" || allowHindi && value === "hi";
  return supported(audio) && (info.defaultLanguage === undefined || info.defaultLanguage === "" || supported(metadataLanguage(info.defaultLanguage))) ? audio : null;
}
function supportedTitle(title: string, allowHindi: boolean): boolean {
  // Titles are a separate display constraint, not a language classifier.
  // Reject other alphabetic scripts in strict English/Tamil results. Names,
  // punctuation, emoji and combining marks do not imply spoken language.
  return [...title].every(char => !/\p{Letter}/u.test(char) || /\p{Script_Extensions=Latin}|\p{Script_Extensions=Tamil}/u.test(char) || allowHindi && /\p{Script=Devanagari}/u.test(char));
}
async function verifiedDiscovery(candidates: YoutubeResult[], key: string, allowHindi=false): Promise<VerifiedVideo[]> {
  const unique = [...new Map(candidates.map(item => [item.id, item])).values()].slice(0, 50);
  if (!unique.length) return [];
  // One videos.list (max 50 IDs) for the entire candidate set, never one
  // request per video. Every candidate must have an exact matching metadata row.
  const metadata = await dataRequest("videos", {
    part: "snippet,statistics", id: unique.map(item => item.id).join(","),
    fields: "items(id,snippet/defaultAudioLanguage,snippet/defaultLanguage,statistics/viewCount)",
  }, key, 50);
  const allowed = new Map(metadata.flatMap(item => {
    const language = verifiedLanguage(item.snippet, allowHindi);
    const rawViews = Number(object(item.statistics).viewCount);
    const viewCount = Number.isFinite(rawViews) && rawViews > 0 ? rawViews : undefined;
    return typeof item.id === "string" && language ? [[item.id, { language, viewCount }] as const] : [];
  }));
  const seenTitles = new Set<string>();
  return unique.flatMap(item => {
    const info = allowed.get(item.id);
    if (!info || !supportedTitle(item.title, allowHindi)) return [];
    const normalizedTitle = item.title.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (normalizedTitle.length >= 12) {
      if (seenTitles.has(normalizedTitle)) return [];
      seenTitles.add(normalizedTitle);
    }
    return [{ item, language: info.language, ...(info.viewCount !== undefined ? { viewCount: info.viewCount } : {}) }];
  });
}
export async function searchYoutube(query: string, key: string, short=false, allowHindi=false): Promise<YoutubeResult[]> {
  const now = Date.now(), q = query.trim();
  if (q.length < 2 || q.length > 100) throw new YoutubeRequestError(400, "Enter 2–100 characters.");
  if (allowHindi && (short || !hasHindiSearchIntent(q))) throw new YoutubeRequestError(400, "Submit an explicit Hindi search.");
  // Search intent is a relevance hint, never proof of spoken language.
  const relevanceLanguage = allowHindi ? "hi" : /[\u0B80-\u0BFF]|\btamil\b/i.test(q) ? "ta" : "en";
  for (const [name, entry] of cache) if (entry.expiry <= now) cache.delete(name);
  const cacheKey = createHash("sha256").update((allowHindi?"hindi:":short?"short:":"search:")+q).digest("hex");
  let entry = cache.get(cacheKey);
  if (!entry) {
    consumeBudget("search", now);
    const items = await dataRequest("search", {
      part: "snippet", type: "video", q, relevanceLanguage, maxResults: "36", safeSearch: "strict", ...(short?{videoDuration:"short"}:{}),
      fields: "items(id/videoId,snippet/title,snippet/channelTitle,snippet/thumbnails/medium/url,snippet/publishedAt)",
    }, key,36);
    const results = items.map(item => result(object(item.id).videoId, item.snippet)).filter((x): x is YoutubeResult => x !== null);
    if (cache.size >= 32) cache.delete(cache.keys().next().value!);
    const expiry = now + 30_000;
    entry = { expiry, results };
    cache.set(cacheKey, entry);
    const cleanup = setTimeout(() => { if (cache.get(cacheKey)?.expiry === expiry) cache.delete(cacheKey); }, 30_000);
    cleanup.unref();
  }
  // All search surfaces share the raw candidate cache and verification.
  // Failed verification can be retried safely, without returning raw candidates.
  const cached = entry;
  cached.filtered ??= verifiedDiscovery(cached.results, key, allowHindi).then(records=>records.map(record=>record.item)).catch(error => {
    cached.filtered = undefined;
    throw error;
  });
  return cached.filtered;
}
export async function checkYoutubeVideo(id: string, key: string) {
  if (!youtubeVideoId.test(id)) throw new YoutubeRequestError(400, "Invalid video identifier.");
  // A fresh status lookup for every explicit Watch request; never use search
  // results or a prior cached status as authority for creating an iframe.
  consumeBudget("lookup");
  const items = await dataRequest("videos", { part: "snippet,status", id, fields: "items(id,snippet/title,snippet/channelTitle,status/embeddable,status/madeForKids,status/privacyStatus,status/uploadStatus)" }, key);
  const item = items.find(value => value.id === id);
  const metadata = item && result(item.id, item.snippet);
  const status = object(item?.status);
  return { id, title: metadata?.title ?? "YouTube video", approved: Boolean(metadata && status.embeddable === true && status.madeForKids === false && (status.privacyStatus === "public" || status.privacyStatus === "unlisted") && (!status.uploadStatus || status.uploadStatus === "processed")), unlisted: status.privacyStatus === "unlisted" };
}



// Dynamic non-personalized candidate pool. Only provider metadata and
// published timestamps are cached; no listener history or identifiers.
type FeaturedCandidate = VerifiedVideo & { topic: number; creator: string };
let featuredCache: {expiry:number;results:FeaturedCandidate[]} | null=null;
let featuredInFlight: Promise<FeaturedCandidate[]> | null=null;

/** Fresh order for every request, even when reusing the cached provider pool.
 * Prefer distinct creators in the first visible batch, balance language and
 * query topic, then vary publication age. Random order only breaks ties. */
export function diversifyFeatured(candidates: readonly FeaturedCandidate[], random:()=>number=Math.random, now=Date.now()): YoutubeResult[] {
  const remaining=[...candidates], result:YoutubeResult[]=[];
  for(let i=remaining.length-1;i>0;i--){
    const j=Math.floor(random()*(i+1));[remaining[i],remaining[j]]=[remaining[j],remaining[i]];
  }
  const creators=new Map<string,number>(),languages=new Map<string,number>(),topics=new Map<number,number>(),ages=new Map<number,number>();
  const age=(candidate:FeaturedCandidate)=>{const days=(now-Date.parse(candidate.item.publishedAt!))/86_400_000;return days<=7?0:days<=21?1:2};
  const count=<K>(map:Map<K,number>,key:K)=>map.get(key)??0;
  const mark=<K>(map:Map<K,number>,key:K)=>map.set(key,count(map,key)+1);
  const popularity=(candidate:FeaturedCandidate)=>candidate.viewCount&&candidate.viewCount>0?Math.min(3,Math.log10(candidate.viewCount+1)*0.4):0;
  const score=(candidate:FeaturedCandidate)=>count(creators,candidate.creator)*20+count(languages,candidate.language)*4+count(topics,candidate.topic)*2+count(ages,age(candidate))-popularity(candidate);
  while(remaining.length){
    let best=0;
    for(let i=1;i<remaining.length;i++)if(score(remaining[i])<score(remaining[best]))best=i;
    const [candidate]=remaining.splice(best,1);result.push(candidate.item);
    mark(creators,candidate.creator);mark(languages,candidate.language);mark(topics,candidate.topic);mark(ages,age(candidate));
  }
  return result;
}
export async function latestFeaturedYoutube(key:string):Promise<YoutubeResult[]> {
  if (featuredCache && featuredCache.expiry>Date.now()) return diversifyFeatured(featuredCache.results);
  if (!featuredInFlight) {
    consumeBudget("recommendations");
    featuredInFlight=(async()=>{
      const after=new Date(Date.now()-45*24*60*60_000).toISOString();
      const topics=[{q:"tech cybersecurity IT jobs mindset podcast habits career communication personal finance interviews",relevanceLanguage:"en"},{q:"Tamil tech cybersecurity IT jobs mindset podcast habits study communication personal finance career",relevanceLanguage:"ta"}];
      const lists=await Promise.allSettled(topics.map(async topic=>{
        consumeBudget("search");
        return dataRequest("search",{part:"snippet",type:"video",...topic,regionCode:"IN",order:"relevance",publishedAfter:after,videoDuration:"long",safeSearch:"strict",maxResults:"24",fields:"items(id/videoId,snippet/title,snippet/channelTitle,snippet/channelId,snippet/publishedAt,snippet/thumbnails/medium/url)"},key,24);
      }));
      if(lists.every(list=>list.status==="rejected"))throw new YoutubeRequestError(503,"Recommendations unavailable. Try again later.");
      const pool=lists.flatMap((list,topic)=>list.status==="fulfilled"?list.value.flatMap(record=>{
        const item=result(object(record.id).videoId,record.snippet);
        if(!item?.publishedAt||Date.parse(item.publishedAt)<Date.parse(after))return [];
        const channelId=object(record.snippet).channelId;
        const creator=typeof channelId==="string"&&channelId.length<=128&&channelId ? channelId : item.channel.trim().toLowerCase()||item.id;
        return [{item,topic,creator}];
      }):[]);
      const byId=new Map(pool.map(candidate=>[candidate.item.id,candidate]));
      return (await verifiedDiscovery(pool.map(candidate=>candidate.item),key)).map(record=>({...record,topic:byId.get(record.item.id)!.topic,creator:byId.get(record.item.id)!.creator}));
    })().then(results=>{featuredCache={expiry:Date.now()+(results.length?60*60_000:60_000),results};return results;}).finally(()=>{featuredInFlight=null;});
  }
  return diversifyFeatured(await featuredInFlight);
}
