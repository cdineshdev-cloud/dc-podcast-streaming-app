import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_CONTENT_WAIT_MS, mutateAdminContent, readAdminCatalog } from "@/lib/admin-content-request";

const never = () => new Promise<Response>(() => {});
const fixture = { category: [], podcast: [], playlist: [{ id: "p1" }], episode: [] };
const create = { action: "create", entity: "playlist", data: { title: "Synthetic" } };
beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("bounded Admin content requests", () => {
  it.each(["headers", "body"])("bounds mutation %s, aborts, never replays", async (mode) => {
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => mode === "headers" ? never() : { ok: true, status: 200, json: () => new Promise(() => {}) } as Response);
    vi.stubGlobal("fetch", fetchMock);
    const result = mutateAdminContent("POST", create).catch(e => e);
    await vi.advanceTimersByTimeAsync(ADMIN_CONTENT_WAIT_MS.mutation);
    expect(await result).toMatchObject({ kind: "ambiguous", message: expect.stringMatching(/may have completed.*Refresh/) });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["headers", "body"])("bounds catalog %s and aborts", async (mode) => {
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => mode === "headers" ? never() : { ok: true, status: 200, json: () => new Promise(() => {}) } as Response);
    vi.stubGlobal("fetch", fetchMock);
    const result = readAdminCatalog().catch(e => e);
    await vi.advanceTimersByTimeAsync(ADMIN_CONTENT_WAIT_MS.catalog);
    expect(await result).toMatchObject({ kind: "catalog", message: expect.stringMatching(/Couldn’t load content/) });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("aborts a disposed catalog read without waiting for timers", async () => {
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => never());
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    const result = readAdminCatalog(controller.signal).catch(e => e);
    controller.abort();
    expect(await result).toMatchObject({ kind: "cancelled" });
    expect(fetchMock.mock.calls[0][1].signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not dispatch a catalog read already cancelled", async () => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController(); controller.abort();
    await expect(readAdminCatalog(controller.signal)).rejects.toMatchObject({ kind: "cancelled" });
    expect(fetchMock).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
  });

  it.each([401])("provides explicit session guidance for %s without waiting for its body", async (status) => {
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => ({ ok: false, status, json: () => new Promise(() => {}) } as Response)); vi.stubGlobal("fetch", fetchMock);
    await expect(mutateAdminContent("POST",create)).rejects.toMatchObject({kind:"session",message:expect.stringMatching(/sign in again in another tab/)});
    await expect(readAdminCatalog()).rejects.toMatchObject({kind:"session"});
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.every(([,init])=>init.signal?.aborted)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([408, 503])("treats HTTP %s as ambiguous, not definitive rejection", async (status) => {
    const fetchMock = vi.fn(async () => Response.json({error:"Gateway error."},{status})); vi.stubGlobal("fetch", fetchMock);
    await expect(mutateAdminContent("POST",create)).rejects.toMatchObject({kind:"ambiguous",message:expect.stringContaining("Gateway error.")});
    expect(fetchMock).toHaveBeenCalledTimes(1); expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps existing explicit pre-write conflict response", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({error:"Move or delete this playlist’s episodes first."},{status:409})));
    await expect(mutateAdminContent("POST",{action:"delete",entity:"playlist",id:"p1"})).rejects.toMatchObject({kind:"rejected"});
  });

  it.each([{ok:false,id:"p1"},{ok:true},{ok:true,id:"wrong"}])("requires an exact POST update receipt", async payload => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(payload)));
    await expect(mutateAdminContent("POST",{action:"update",entity:"playlist",id:"p1"})).rejects.toMatchObject({kind:"ambiguous"});
  });

  it("accepts the documented POST/PATCH acknowledgements and valid catalog", async () => {
    const fetchMock=vi.fn()
      .mockResolvedValueOnce(Response.json({ok:true,id:"p1"}))
      .mockResolvedValueOnce(Response.json({ok:true}))
      .mockResolvedValueOnce(Response.json(fixture))
      .mockResolvedValueOnce(Response.json({category:[],podcast:[],playlist:[]}));
    vi.stubGlobal("fetch",fetchMock);
    await expect(mutateAdminContent("POST",create)).resolves.toBeUndefined();
    await expect(mutateAdminContent("PATCH",{episodeId:"e1",playlistId:"p1",direction:"up"})).resolves.toBeUndefined();
    await expect(readAdminCatalog()).resolves.toEqual(fixture);
    await expect(readAdminCatalog()).rejects.toMatchObject({kind:"catalog"});
    expect(vi.getTimerCount()).toBe(0);
  });

  it("ignores a late successful receipt after the local deadline", async () => {
    let resolveLate: (r: Response) => void = () => {};
    const fetchMock = vi.fn(() => new Promise<Response>(r => {resolveLate=r;}));
    vi.stubGlobal("fetch",fetchMock);
    const result=mutateAdminContent("POST",create).catch(e=>e);
    await vi.advanceTimersByTimeAsync(ADMIN_CONTENT_WAIT_MS.mutation);
    expect(await result).toMatchObject({kind:"ambiguous"});
    resolveLate(Response.json({ok:true,id:"p1"}));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1); expect(vi.getTimerCount()).toBe(0);
  });
});
