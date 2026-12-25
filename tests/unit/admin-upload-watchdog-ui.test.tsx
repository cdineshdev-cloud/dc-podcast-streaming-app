// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { AdminDashboard } from "@/components/admin/admin-dashboard";
import { CLOUDINARY_INACTIVITY_MS } from "@/lib/admin-upload-watchdog";

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it("a stalled provider upload unlocks Admin and keeps the selected cover and form text without retrying or saving", async () => {
  vi.useFakeTimers();
  const catalog={category:[],podcast:[],playlist:[],episode:[]};
  const fetchMock=vi.fn(async(url:string)=>{
    if(url==="/api/admin/content")return Response.json(catalog);
    if(url==="/api/admin/upload-signature")return Response.json({provider:"cloudinary",timestamp:1,folder:"fixture",public_id:"fixture",overwrite:false,unique_filename:false,signature:"synthetic",apiKey:"synthetic",cloudName:"fixture",resourceType:"image"});
    throw new Error("Unexpected fetch "+url);
  });
  vi.stubGlobal("fetch",fetchMock);
  let aborts=0,sends=0;
  class SilentXHR {
    readyState=1; upload={}; onreadystatechange=null; onload=null; onerror=null; ontimeout=null; onabort=null;
    open(){ /* synthetic only */ }
    send(){sends++}
    abort(){aborts++}
  }
  vi.stubGlobal("XMLHttpRequest",SilentXHR);
  const NativeFormData=FormData;
  // JSDOM's synthetic FileList property is not copied by its FormData
  // constructor. In this test only, mirror the real browser's selected file.
  const formData=vi.fn(function(formElement?:HTMLFormElement){
    const data=new NativeFormData(formElement);
    const cover=formElement?.querySelector<HTMLInputElement>('input[name="coverFile"]')?.files?.[0];
    if(cover)data.set("coverFile",cover);
    return data;
  });
  vi.stubGlobal("FormData",formData);
  await act(async()=>{render(createElement(AdminDashboard,{email:"fixture@example.invalid"}));});
  fireEvent.change(screen.getByLabelText("Title"),{target:{value:"Unsaved playlist"}});
  const cover=screen.getByLabelText("Cover image") as HTMLInputElement;
  const selected=new File(["synthetic"],"cover.png",{type:"image/png"});
  fireEvent.change(cover,{target:{files:[selected]}});
  await act(async()=>{fireEvent.click(screen.getByRole("button",{name:"Create playlist"}));});
  expect(sends).toBe(1);
  expect(screen.getByRole("button",{name:"Saving…"})).toBeDisabled();
  expect(screen.getByRole("progressbar",{name:"Cover upload"})).toBeVisible();
  await act(async()=>{await vi.advanceTimersByTimeAsync(CLOUDINARY_INACTIVITY_MS);});
  expect(screen.getByRole("alert")).toHaveTextContent(/may or may not have reached the provider/i);
  expect(screen.getByRole("button",{name:"Create playlist"})).toBeEnabled();
  expect(screen.getByLabelText("Title")).toHaveValue("Unsaved playlist");
  expect(screen.getByLabelText("Cover image")).toBe(cover);
  expect(cover.files?.[0]).toBe(selected);
  expect(screen.queryByRole("progressbar",{name:"Cover upload"})).not.toBeInTheDocument();
  expect(aborts).toBe(1); expect(sends).toBe(1);
  expect(fetchMock.mock.calls.filter(([url])=>url==="/api/admin/upload-signature")).toHaveLength(1);
  expect(fetchMock.mock.calls.filter(([url])=>url==="/api/admin/content")).toHaveLength(1);
});
