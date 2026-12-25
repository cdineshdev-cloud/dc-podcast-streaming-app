import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { requestUploadJson, uploadB2Relay, UPLOAD_WAIT_MS } from "@/lib/admin-upload-request";

const id="b640090d-a209-4da1-ad53-de13b336e924", key="pod/audio/"+id+".wav";
const file=()=>new File(["12345"],"synthetic.wav",{type:"audio/wav"});
const fixtures: Record<string,Record<string,unknown>>={start:{job:id,chunkBytes:3},chunk:{ok:true},finish:{key,bytes:5,format:"wav"},cancel:{ok:true}};
const waitForever=()=>new Promise<Response>(()=>{});
const steps=(mock:ReturnType<typeof vi.fn>)=>mock.mock.calls.map(([url])=>new URL(String(url),"https://synthetic.invalid").searchParams.get("action")??"signature");
const noOutcome=/Check (the )?outcome before retrying|Check the outcome before starting again/;
beforeEach(()=>{vi.useFakeTimers()});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()});

function relayMock(hook:(step:string, options:RequestInit)=>Promise<Response>|Response|undefined=()=>undefined){
  const mock=vi.fn(async(url:string,options:RequestInit)=>{
    const step=new URL(url,"https://synthetic.invalid").searchParams.get("action")!;
    return hook(step,options)??Response.json(fixtures[step]);
  });
  vi.stubGlobal("fetch",mock);return mock;
}

describe("bounded admin upload requests",()=>{
  it("bounds a stalled signature and releases a misbehaving fetch even if it ignores abort", async()=>{
    const mock=vi.fn(()=>waitForever());vi.stubGlobal("fetch",mock);
    const outcome=requestUploadJson("/api/admin/upload-signature",{method:"POST"},"signature").catch(e=>e);
    await vi.advanceTimersByTimeAsync(UPLOAD_WAIT_MS.signature);
    expect((await outcome).message).toMatch(/No media upload was started/);
    expect((await outcome).message).toMatch(/selected file and details are kept/);
    const [,init]=mock.mock.calls[0] as unknown as [string,RequestInit];
    expect(init.signal?.aborted).toBe(true);expect(mock).toHaveBeenCalledTimes(1);expect(vi.getTimerCount()).toBe(0);
  });

  it("bounds the signature response body even after headers have arrived",async()=>{
    const mock=vi.fn(async()=>({ok:true,status:200,json:()=>new Promise(()=>{})} as Response));vi.stubGlobal("fetch",mock);
    const outcome=requestUploadJson("/api/admin/upload-signature",{method:"POST"},"signature").catch(e=>e);
    await vi.advanceTimersByTimeAsync(UPLOAD_WAIT_MS.signature);
    expect((await outcome).message).toMatch(/timed out/);
    const [,init]=mock.mock.calls[0] as unknown as [string,RequestInit];
    expect(init.signal?.aborted).toBe(true);expect(vi.getTimerCount()).toBe(0);
  });

  it("allows sequential chunks that together take longer than any one request window",async()=>{
    const mock=relayMock((step)=>step==="chunk"?new Promise(resolve=>setTimeout(()=>resolve(Response.json({ok:true})),UPLOAD_WAIT_MS.chunk-10)):undefined);
    const progress=vi.fn(), selected=file(), duration=vi.fn(async()=>1);
    const result=uploadB2Relay(selected,progress,duration);
    await vi.advanceTimersByTimeAsync(2*(UPLOAD_WAIT_MS.chunk-10));
    await expect(result).resolves.toEqual({b2AudioKey:key,secure_url:"/api/audio/pending",bytes:5,format:"wav",duration:1});
    expect(steps(mock)).toEqual(["start","chunk","chunk","finish"]);expect(progress.mock.calls.map(([n])=>n)).toEqual([57,95,100]);expect(duration).toHaveBeenCalledWith(selected);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["start","chunk","finish"] as const)("does not auto-cancel or retry a stalled %s",async step=>{
    const mock=relayMock(s=>s===step?waitForever():undefined), progress=vi.fn(), duration=vi.fn(async()=>1);
    const outcome=uploadB2Relay(file(),progress,duration).catch(e=>e);
    await vi.advanceTimersByTimeAsync(UPLOAD_WAIT_MS[step]);
    expect((await outcome).message).toMatch(noOutcome);
    expect(steps(mock)).toEqual(step==="start"?["start"]:step==="chunk"?["start","chunk"]:["start","chunk","chunk","finish"]);
    expect(mock.mock.calls.at(-1)?.[1].signal?.aborted).toBe(true);
    expect(duration).not.toHaveBeenCalled();expect(progress).not.toHaveBeenCalledWith(100);expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["chunk","finish"] as const)("does not retry or cancel when %s JSON body stalls after headers",async step=>{
    const mock=relayMock(s=>s===step?{ok:true,status:200,json:()=>new Promise(()=>{})} as Response:undefined);
    const outcome=uploadB2Relay(file(),vi.fn(),async()=>1).catch(e=>e);
    await vi.advanceTimersByTimeAsync(UPLOAD_WAIT_MS[step]);expect((await outcome).message).toMatch(/timed out/);
    expect(steps(mock)).not.toContain("cancel");expect(mock.mock.calls.at(-1)?.[1].signal?.aborted).toBe(true);
  });

  it.each([{status:502,body:{error:"network lost"}},{status:409,body:{error:"Audio blocks are missing."}},{status:200,body:{key:"wrong"}}])("never cancels or returns metadata after finish error/incomplete receipt $status",async({status,body})=>{
    const progress=vi.fn(),duration=vi.fn(async()=>1),mock=relayMock(step=>step==="finish"?Response.json(body,{status}):undefined);
    const outcome=await uploadB2Relay(file(),progress,duration).catch(e=>e);
    expect(outcome.message).toMatch(/audio upload may have completed/);expect(steps(mock)).toEqual(["start","chunk","chunk","finish"]);
    expect(duration).not.toHaveBeenCalled();expect(progress).not.toHaveBeenCalledWith(100);expect(vi.getTimerCount()).toBe(0);
  });

  it("ignores a late successful finish receipt after the local deadline and never publishes metadata or 100%",async()=>{
    let lateResolve:(response:Response)=>void=()=>{};
    const progress=vi.fn(),duration=vi.fn(async()=>1);
    const mock=relayMock(step=>step==="finish"?new Promise(resolve=>{lateResolve=resolve}):undefined);
    const outcome=uploadB2Relay(file(),progress,duration).catch(e=>e);
    await vi.advanceTimersByTimeAsync(UPLOAD_WAIT_MS.finish);
    expect((await outcome).message).toMatch(/audio upload may have completed/);
    lateResolve(Response.json(fixtures.finish));
    await vi.advanceTimersByTimeAsync(0);
    expect(duration).not.toHaveBeenCalled();expect(progress).not.toHaveBeenCalledWith(100);
    expect(steps(mock)).toEqual(["start","chunk","chunk","finish"]);expect(vi.getTimerCount()).toBe(0);
  });

  it("does not cancel or retry a finish request whose connection rejects",async()=>{
    const mock=relayMock(step=>{if(step==="finish")throw TypeError("synthetic connection loss");return undefined;});
    const outcome=await uploadB2Relay(file(),vi.fn(),async()=>1).catch(e=>e);
    expect(outcome.message).toMatch(/audio upload may have completed/);
    expect(steps(mock)).toEqual(["start","chunk","chunk","finish"]);
  });

  it("does not cancel after a chunk network failure or unreadable response",async()=>{
    for(const mode of ["network","unreadable"]){
      const mock=relayMock(step=>{
        if(step!=="chunk")return;
        if(mode==="network")throw Error("synthetic disconnected");
        return new Response("not JSON",{status:400});
      });
      const result=await uploadB2Relay(file(),vi.fn(),async()=>1).catch(e=>e);
      expect(result.message).toMatch(/audio block may have reached storage/);expect(steps(mock)).toEqual(["start","chunk"]);
    }
  });

  it("preserves a single known definitive pre-finish cleanup and stops waiting if that cleanup stalls",async()=>{
    const mock=relayMock(step=>step==="chunk"?Response.json({error:"Audio block is incomplete."},{status:400}):step==="cancel"?waitForever():undefined);
    const outcome=uploadB2Relay(file(),vi.fn(),async()=>1).catch(e=>e);
    await vi.advanceTimersByTimeAsync(UPLOAD_WAIT_MS.cancel);
    expect((await outcome).message).toMatch(/Staging cleanup could not be confirmed/);expect(steps(mock)).toEqual(["start","chunk","cancel"]);
    expect(mock.mock.calls.at(-1)?.[1].signal?.aborted).toBe(true);expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps the original documented rejection when known pre-finish cleanup succeeds",async()=>{
    const mock=relayMock(step=>step==="chunk"?Response.json({error:"Invalid upload block."},{status:400}):undefined);
    const outcome=await uploadB2Relay(file(),vi.fn(),async()=>1).catch(e=>e);
    expect(outcome.message).toBe("Invalid upload block.");expect(steps(mock)).toEqual(["start","chunk","cancel"]);
  });
});
