// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const mocked = vi.hoisted(() => ({
  requireAdmin: vi.fn(), getFirebaseAdmin: vi.fn(), uploadToB2: vi.fn(), getCloudinary: vi.fn(), destroy: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ requireAdmin: mocked.requireAdmin }));
vi.mock("@/lib/firebase/admin", () => ({ getFirebaseAdmin: mocked.getFirebaseAdmin }));
vi.mock("@/lib/b2-audio", () => ({ uploadToB2: mocked.uploadToB2, checkB2Audio: vi.fn(), removeB2Audio: vi.fn(), assembleB2Audio: vi.fn(), cleanB2Blocks: vi.fn(), saveB2Block: vi.fn() }));
vi.mock("@/lib/cloudinary", () => ({ getCloudinary: mocked.getCloudinary }));
vi.mock("firebase-admin/firestore", () => ({ FieldValue: {} }));

import { GET, POST, PATCH } from "@/app/api/admin/content/route";
import { POST as signUpload } from "@/app/api/admin/upload-signature/route";
import { POST as removeAsset } from "@/app/api/admin/assets/delete/route";
import { POST as relay } from "@/app/api/admin/audio-relay/route";

const site = "https://pod.example.invalid";
const request = (path: string, method: string, body: object = {}, origin = site) => new Request(site + path, { method, headers: { origin, "Content-Type": "application/json" }, body: JSON.stringify(body) });
function nonCacheable(result: Response, status: number) {
  expect(result.status).toBe(status);
  expect(result.headers.get("cache-control")).toBe("private, no-store");
}
beforeEach(() => {
  vi.resetAllMocks();
  mocked.requireAdmin.mockResolvedValue({uid:"synthetic-admin",email:"qa@example.invalid"});
  mocked.getFirebaseAdmin.mockReturnValue({firestore:{collection:()=>({orderBy:()=>({get:async()=>({docs:[{id:"synthetic-draft",data:()=>({title:"Private synthetic draft",status:"draft"})}]})})})}});
  mocked.uploadToB2.mockReturnValue(true);
  mocked.getCloudinary.mockReturnValue({uploader:{destroy:mocked.destroy}});
  mocked.destroy.mockResolvedValue({result:"ok"});
});
it("refuses every anonymous admin API before storage and serves no-cache responses", async () => {
  mocked.requireAdmin.mockRejectedValue(new Error("UNAUTHORIZED"));
  const responses = await Promise.all([
    GET(), POST(request("/api/admin/content","POST")), PATCH(request("/api/admin/content","PATCH")),
    signUpload(request("/api/admin/upload-signature","POST")), removeAsset(request("/api/admin/assets/delete","POST")),
    relay(request("/api/admin/audio-relay?action=start","POST")),
  ]);
  responses.forEach(response=>nonCacheable(response,401));
  expect(mocked.getFirebaseAdmin).not.toHaveBeenCalled();
  expect(mocked.getCloudinary).not.toHaveBeenCalled();
  expect(mocked.uploadToB2).not.toHaveBeenCalled();
});
it("never caches authenticated draft content, approved upload hints or deletion results", async () => {
  const content = await GET(); nonCacheable(content,200);
  expect(JSON.stringify(await content.json())).toContain("Private synthetic draft");
  const upload = await signUpload(request("/api/admin/upload-signature","POST",{kind:"audio",filename:"synthetic.mp3",provider:"b2"}));
  nonCacheable(upload,200); expect(await upload.json()).toEqual({provider:"b2-relay"});
  const outside = await removeAsset(request("/api/admin/assets/delete","POST",{publicId:"outside/fixture",kind:"image"}));
  nonCacheable(outside,403); expect(mocked.getCloudinary).not.toHaveBeenCalled();
  const removed = await removeAsset(request("/api/admin/assets/delete","POST",{publicId:"dc-podcast-studio/fixture",kind:"image"}));
  nonCacheable(removed,200); expect(await removed.json()).toEqual({ok:true}); expect(mocked.destroy).toHaveBeenCalledOnce();
  mocked.getFirebaseAdmin.mockClear();
  const otherOrigin = await relay(request("/api/admin/audio-relay?action=start","POST",{},"https://other.invalid"));
  nonCacheable(otherOrigin,403); expect(mocked.getFirebaseAdmin).not.toHaveBeenCalled();
});


it("blocks origin and MIME attacks on every authenticated mutation before any application provider", async () => {
  const mutations = [
    [POST, "/api/admin/content", "POST", {action:"delete",entity:"episode",id:"fixture-episode"}],
    [PATCH, "/api/admin/content", "PATCH", {playlistId:"fixture-playlist",episodeId:"fixture-episode",direction:"up"}],
    [signUpload, "/api/admin/upload-signature", "POST", {kind:"audio",filename:"fixture.mp3",provider:"b2"}],
    [removeAsset, "/api/admin/assets/delete", "POST", {publicId:"dc-podcast-studio/synthetic-only",kind:"image"}],
    [relay, "/api/admin/audio-relay?action=start", "POST", {filename:"fixture.mp3",size:10}],
  ] as const;
  for (const [handler,path,method,body] of mutations) {
    const headers: Record<string,string>[] = [
      { origin: "https://sibling.example.invalid", "sec-fetch-site": "same-site", "Content-Type": "text/plain" },
      { origin: "https://other.invalid", "Content-Type": "application/json" },
      { origin: "null", "Content-Type": "application/json" },
      { "Content-Type": "application/json" },
      { origin: site, "sec-fetch-site": "cross-site", "Content-Type": "application/json" },
      { origin: "https://other.invalid", host: "pod.example.invalid", "x-forwarded-host": "other.invalid", "Content-Type": "application/json" },
    ];
    for (const header of headers) {
      nonCacheable(await handler(new Request(site+path, {method,headers:header,body:JSON.stringify(body)})),403);
    }
    nonCacheable(await handler(new Request(site+path,{method,headers:{origin:site,"Content-Type":"text/plain"},body:JSON.stringify(body)})),415);
  }
  expect(mocked.getFirebaseAdmin).not.toHaveBeenCalled();
  expect(mocked.getCloudinary).not.toHaveBeenCalled();
  expect(mocked.destroy).not.toHaveBeenCalled();
  expect(mocked.uploadToB2).not.toHaveBeenCalled();
});

it("normalizes the framework URL hostname for allowed B2 control requests without requiring JSON for binary chunks", async () => {
  const normalized = (path:string, body: BodyInit, type:string) => new Request("http://localhost:49291"+path, {method:"POST",headers:{origin:"http://127.0.0.1:49291",host:"127.0.0.1:49291","sec-fetch-site":"same-origin","Content-Type":type},body});
  const start = await relay(normalized("/api/admin/audio-relay?action=start","{}", "application/json; charset=UTF-8"));
  nonCacheable(start,400); // valid origin, intentionally invalid start fields
  expect(mocked.uploadToB2).toHaveBeenCalledOnce();
  mocked.getFirebaseAdmin.mockClear();
  const chunk = await relay(normalized("/api/admin/audio-relay?action=chunk&job=invalid",new Uint8Array([1,2,3]),"application/octet-stream"));
  nonCacheable(chunk,400); // validates job ID, not JSON
  expect(mocked.getFirebaseAdmin).toHaveBeenCalledOnce();
});
