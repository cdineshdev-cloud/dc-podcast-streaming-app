import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLOUDINARY_INACTIVITY_MS, uploadCloudinaryForm } from "@/lib/admin-upload-watchdog";

class MockXHR {
  static last: MockXHR;
  upload = { onprogress: null as ((e: { loaded: number; total: number; lengthComputable: boolean }) => void) | null, onload: null as (() => void) | null };
  readyState = 0;
  status = 0;
  responseText = "";
  onreadystatechange: (() => void) | null = null;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  onabort: (() => void) | null = null;
  sent = vi.fn();
  abort = vi.fn(() => this.onabort?.());
  open = vi.fn(() => { this.readyState = 1; });
  send = vi.fn((form: FormData) => this.sent(form));
  constructor() { MockXHR.last = this; }
}
const endpoint = "https://synthetic.invalid/upload";
const form = () => { const data = new FormData(); data.append("file", new File(["synthetic"], "fixture.png")); return data; };
const unknown = /may or may not have reached the provider/i;
beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal("XMLHttpRequest", MockXHR); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("Cloudinary upload inactivity watchdog", () => {
  it("rejects an entirely silent request, aborts once, clears all handlers, preserves the original form", async () => {
    const data = form(), report = vi.fn();
    const outcome = uploadCloudinaryForm(endpoint, data, report).catch(e => e);
    const xhr = MockXHR.last;
    const lateLoad = xhr.onload!;
    expect(xhr.sent).toHaveBeenCalledWith(data);
    await vi.advanceTimersByTimeAsync(CLOUDINARY_INACTIVITY_MS - 1);
    expect(xhr.abort).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect((await outcome).message).toMatch(/two minutes without progress/);
    expect((await outcome).message).toMatch(unknown);
    expect(xhr.abort).toHaveBeenCalledTimes(1);
    expect(xhr.onload).toBeNull();
    expect(xhr.onerror).toBeNull();
    expect(xhr.ontimeout).toBeNull();
    expect(xhr.onabort).toBeNull();
    expect(xhr.onreadystatechange).toBeNull();
    expect(xhr.upload.onprogress).toBeNull();
    expect(xhr.upload.onload).toBeNull();
    xhr.status = 200; xhr.responseText = JSON.stringify({ secure_url: "https://synthetic.invalid/late.png" });
    lateLoad();
    expect(report).not.toHaveBeenCalled();
    expect(xhr.sent).toHaveBeenCalledTimes(1);
    expect(data.get("file")).toBeInstanceOf(File);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("allows a long upload when real byte progress advances and settles at a confirmed successful response", async () => {
    const report = vi.fn(), outcome = uploadCloudinaryForm(endpoint, form(), report);
    const xhr = MockXHR.last;
    for (const loaded of [1, 10, 50, 100]) {
      await vi.advanceTimersByTimeAsync(CLOUDINARY_INACTIVITY_MS - 10);
      xhr.upload.onprogress?.({ loaded, total: 100, lengthComputable: true });
      expect(xhr.abort).not.toHaveBeenCalled();
    }
    expect(report).toHaveBeenLastCalledWith(99);
    xhr.upload.onload?.();
    await vi.advanceTimersByTimeAsync(CLOUDINARY_INACTIVITY_MS - 10);
    xhr.readyState = 2; xhr.onreadystatechange?.();
    await vi.advanceTimersByTimeAsync(CLOUDINARY_INACTIVITY_MS - 10);
    xhr.status = 201; xhr.responseText = JSON.stringify({ secure_url: "https://synthetic.invalid/ok.png", bytes: 100 });
    xhr.onload?.();
    await expect(outcome).resolves.toEqual({ secure_url: "https://synthetic.invalid/ok.png", bytes: 100 });
    expect(report).toHaveBeenLastCalledWith(100);
    expect(xhr.abort).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not reset the watchdog for repeated or regressive progress/ready-state events", async () => {
    const outcome=uploadCloudinaryForm(endpoint, form(), vi.fn()).catch(e=>e);
    const xhr=MockXHR.last;
    xhr.upload.onprogress?.({ loaded: 10, total: 100, lengthComputable: true });
    await vi.advanceTimersByTimeAsync(CLOUDINARY_INACTIVITY_MS - 1);
    xhr.upload.onprogress?.({ loaded: 10, total: 100, lengthComputable: true });
    xhr.upload.onprogress?.({ loaded: 2, total: 100, lengthComputable: true });
    xhr.onreadystatechange?.();
    await vi.advanceTimersByTimeAsync(1);
    expect((await outcome).message).toMatch(unknown);
    expect(xhr.abort).toHaveBeenCalledTimes(1);
  });

  it.each(["onerror", "ontimeout", "onabort"] as const)("settles exactly once and reports ambiguous result for %s", async event => {
    const report=vi.fn(), outcome=uploadCloudinaryForm(endpoint,form(),report).catch(e=>e);
    const xhr=MockXHR.last, late=xhr.onload!;
    xhr[event]?.();
    expect((await outcome).message).toMatch(unknown);
    xhr.status=200; xhr.responseText='{"secure_url":"https://synthetic.invalid/late"}';late();
    expect(report).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    expect(xhr.sent).toHaveBeenCalledTimes(1);
  });

  it.each([{ status: 400, body: '{"error":{"message":"Invalid file"}}', message: /Invalid file/ },
    { status: 503, body: '{}', message: unknown }, { status: 200, body: 'not-json', message: unknown },
    { status: 200, body: '{}', message: unknown }])("rejects provider HTTP/malformed outcome %s without reporting 100", async ({status,body,message})=>{
    const report=vi.fn(), outcome=uploadCloudinaryForm(endpoint,form(),report).catch(e=>e);
    const xhr=MockXHR.last; xhr.status=status; xhr.responseText=body; xhr.onload?.();
    expect((await outcome).message).toMatch(message);
    expect(report).not.toHaveBeenCalledWith(100);
    expect(vi.getTimerCount()).toBe(0);
  });
});
