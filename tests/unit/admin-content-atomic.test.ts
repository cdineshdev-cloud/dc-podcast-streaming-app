import { beforeEach, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({
  requireAdmin: vi.fn(), firebase: vi.fn(), batchCreate: vi.fn(), batchCommit: vi.fn(), batchUpdate: vi.fn(),
  directCreate: vi.fn(), directAudit: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ requireAdmin: mock.requireAdmin }));
vi.mock("@/lib/firebase/admin", () => ({ getFirebaseAdmin: mock.firebase }));
vi.mock("@/lib/b2-audio", () => ({ checkB2Audio: vi.fn(), removeB2Audio: vi.fn() }));
vi.mock("@/lib/cloudinary", () => ({ getCloudinary: vi.fn() }));
vi.mock("firebase-admin/firestore", () => ({ FieldValue: { serverTimestamp: () => "server-time", delete: () => "delete-value" } }));

import { GET, POST } from "@/app/api/admin/content/route";

function createPlaylist() {
  return new Request("https://pod.example.invalid/api/admin/content", {
    method: "POST", headers: { origin: "https://pod.example.invalid", "Content-Type": "application/json" }, body: JSON.stringify({ action:"create",entity:"playlist",data:{
      podcastId:"fixture-series",title:"Fixture playlist",description:"Synthetic normal edit",order:1,status:"draft",
    } }),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mock.requireAdmin.mockResolvedValue({ uid:"fixture-admin",email:"qa@example.invalid" });
  mock.firebase.mockReturnValue({ firestore:{
    batch:()=>({create:mock.batchCreate,update:mock.batchUpdate,commit:mock.batchCommit}),
    collection:(name:string)=>({
      doc:()=>({id:name==="playlists"?"fixture-playlist":"fixture-audit",create:mock.directCreate}),
      add:mock.directAudit,
    }),
  }});
});

it("commits normal content creation and its audit record together",async()=>{
  mock.batchCommit.mockResolvedValue([]);
  const response=await POST(createPlaylist());
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ok:true,id:"fixture-playlist"});
  expect(mock.batchCreate).toHaveBeenNthCalledWith(1,expect.objectContaining({id:"fixture-playlist"}),expect.objectContaining({title:"Fixture playlist"}));
  expect(mock.batchCreate).toHaveBeenNthCalledWith(2,expect.objectContaining({id:"fixture-audit"}),expect.objectContaining({entityId:"fixture-playlist",action:"create"}));
  expect(mock.batchCommit).toHaveBeenCalledTimes(1);
  expect(mock.directCreate).not.toHaveBeenCalled();
  expect(mock.directAudit).not.toHaveBeenCalled();
});

it("does not report success or expose backend diagnostics when a batch fails",async()=>{
  mock.batchCommit.mockRejectedValue(new Error("fixture private provider detail"));
  const response=await POST(createPlaylist());
  expect(response.status).toBe(503);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(JSON.stringify(await response.json())).not.toContain("fixture private");
  expect(mock.directCreate).not.toHaveBeenCalled();
});

it("rejects ordinary unauthenticated admin reads and writes before touching storage",async()=>{
  mock.requireAdmin.mockRejectedValue(new Error("UNAUTHORIZED"));
  for (const result of [await GET(), await POST(createPlaylist())]) {
    expect(result.status).toBe(401);
    expect(result.headers.get("cache-control")).toBe("private, no-store");
  }
  expect(mock.firebase).not.toHaveBeenCalled();
});


it("persists explicit playlist availability on create/update and leaves a legacy update unchanged", async () => {
  mock.batchCommit.mockResolvedValue([]);
  const input = await createPlaylist().json();
  const send = (action: string, availability?: string) => POST(new Request("https://pod.example.invalid/api/admin/content",{
    method:"POST",headers:{origin:"https://pod.example.invalid","Content-Type":"application/json"},
    body:JSON.stringify({...input,action,id:"fixture-playlist",data:{...input.data,...(availability ? {availability} : {})}}),
  }));
  expect((await send("create")).status).toBe(200);
  expect(mock.batchCreate.mock.calls[0][1].availability).toBe("online-offline");
  expect((await send("update","online-only")).status).toBe(200);
  expect(mock.batchUpdate.mock.calls[0][1].availability).toBe("online-only");
  expect((await send("update")).status).toBe(200);
  expect(mock.batchUpdate.mock.calls[1][1]).not.toHaveProperty("availability");
  expect((await send("update","online-offline")).status).toBe(200);
  expect(mock.batchUpdate.mock.calls[2][1].availability).toBe("online-offline");
  expect((await send("update","invalid")).status).toBe(400);
  expect(mock.batchUpdate).toHaveBeenCalledTimes(3);
});
