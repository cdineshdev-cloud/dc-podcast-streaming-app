// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AdminDashboard } from "@/components/admin/admin-dashboard";
import { ADMIN_CONTENT_WAIT_MS } from "@/lib/admin-content-request";

const playlist = { id: "p1", title: "Existing playlist", description: "Old details", status: "published", order: 1, podcastId: "fixture" };
const song = { id: "e1", title: "Existing தமிழ் audio", description: "Old details", playlistId: "p1", podcastId: "fixture", status: "draft", order: 1, audioUrl: "/api/audio/e1?v=old", b2AudioKey: "pod/audio/old.m4a", format: "m4a" };
const catalog = { category: [], podcast: [], playlist: [playlist], episode: [song] };
const signatures = { provider:"cloudinary",timestamp:1,folder:"fixture",public_id:"fixture",overwrite:false,unique_filename:false,signature:"synthetic",apiKey:"synthetic",cloudName:"fixture",resourceType:"image" };
beforeEach(()=>vi.useFakeTimers());
afterEach(()=>{cleanup();vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks()});
const mount = async () => { await act(async () => { render(createElement(AdminDashboard, { email:"fixture@example.invalid" })); }); };
const tick = async (ms: number) => { await act(async()=>{await vi.advanceTimersByTimeAsync(ms)}); };
const click = async (element: HTMLElement) => { await act(async()=>{fireEvent.click(element)}); };

it("keeps selected cover, title and old catalog on ambiguous metadata wait; refresh never replays an upload or mutation",async()=>{
  const calls: string[]=[];
  const fetchMock=vi.fn(async(url:string, init?:RequestInit)=>{
    calls.push(url.includes("signature")?"signature":init?.method??"GET");
    if(url.includes("signature"))return Response.json(signatures);
    if(init?.method==="POST")return {ok:true,status:200,json:()=>new Promise(()=>{})} as Response;
    return Response.json(catalog);
  });
  vi.stubGlobal("fetch", fetchMock);
  let sends=0;
  class ReceiptXHR {
    readyState=1; status=200; responseText=JSON.stringify({secure_url:"https://synthetic.invalid/cover.png"});
    upload={}; onreadystatechange=null; onload: (()=>void)|null=null; onerror=null; ontimeout=null; onabort=null;
    open() { /* synthetic only */ }
    send(){ sends++; this.onload?.(); }
    abort(){ throw Error("Unexpected provider abort"); }
  }
  vi.stubGlobal("XMLHttpRequest",ReceiptXHR);
  const NativeFormData=FormData;
  vi.stubGlobal("FormData",vi.fn(function(formElement?:HTMLFormElement){
    const data=new NativeFormData(formElement);
    const cover=formElement?.querySelector<HTMLInputElement>('input[name="coverFile"]')?.files?.[0];
    if(cover)data.set("coverFile",cover);
    return data;
  }));
  await mount();
  const title=screen.getByLabelText("Title"), cover=screen.getByLabelText("Cover image") as HTMLInputElement;
  const selected=new File(["synthetic"],"fixture.png",{type:"image/png"});
  fireEvent.change(title,{target:{value:"Unsaved title"}});
  fireEvent.change(cover,{target:{files:[selected]}});
  await click(screen.getByRole("button",{name:"Create playlist"}));
  expect(calls).toEqual(["GET","signature","POST"]);
  expect(screen.getByText("Saving details…")).toBeVisible();
  await tick(ADMIN_CONTENT_WAIT_MS.mutation);
  expect(screen.getByRole("alert")).toHaveTextContent(/change may have completed/);
  expect(screen.getByLabelText("Title")).toHaveValue("Unsaved title");
  expect(screen.getByLabelText("Cover image")).toBe(cover);
  expect(cover.files?.[0]).toBe(selected);
  expect(screen.getByRole("button",{name:"Edit Existing playlist"})).toBeVisible();
  expect(screen.getByRole("button",{name:"Create playlist"})).toBeDisabled();
  expect(screen.getByRole("button",{name:"Delete Existing playlist"})).toBeDisabled();
  expect(sends).toBe(1);
  await click(screen.getByRole("button",{name:"Refresh library"}));
  expect(calls).toEqual(["GET","signature","POST","GET"]);
  expect(screen.getByRole("button",{name:"Create playlist"})).toBeEnabled();
  expect(title).toHaveValue("Unsaved title");expect(cover.files?.[0]).toBe(selected);
  expect(sends).toBe(1);expect(vi.getTimerCount()).toBe(0);
});

it("confirmed creation resets the form once even if refreshing the catalog times out, never replays, preserves the old catalog",async()=>{
  let reads=0;
  const fetchMock=vi.fn(async(_url:string,init?:RequestInit)=>{
    if(init?.method==="POST")return Response.json({ok:true,id:"new"});
    if(++reads===2)return new Promise<Response>(()=>{});
    return Response.json(catalog);
  });
  vi.stubGlobal("fetch",fetchMock);
  await mount();
  fireEvent.change(screen.getByLabelText("Title"),{target:{value:"Confirmed new"}});
  await click(screen.getByRole("button",{name:"Create playlist"}));
  expect(screen.getByText("Content created.")).toBeVisible();
  expect(screen.getByLabelText("Title")).toHaveValue("");
  expect(screen.getByRole("button",{name:"Edit Existing playlist"})).toBeVisible();
  await tick(ADMIN_CONTENT_WAIT_MS.catalog);
  expect(screen.getByText(/Content created. The change was confirmed, but the library could not be refreshed/)).toBeVisible();
  expect(screen.getByRole("button",{name:"Create playlist"})).toBeDisabled();
  expect(screen.getByRole("button",{name:"Edit Existing playlist"})).toBeVisible();
  await click(screen.getByRole("button",{name:"Refresh library"}));
  expect(screen.getByRole("button",{name:"Create playlist"})).toBeEnabled();
  expect(fetchMock.mock.calls.filter(([,init])=>init?.method==="POST")).toHaveLength(1);
  expect(vi.getTimerCount()).toBe(0);
});

it("expired metadata session retains the prior episode's B2 identity and draft, waits for explicit successful refresh, no reauthentication or retry is automatic",async()=>{
  let reads=0;
  const fetchMock=vi.fn(async(_url:string,init?:RequestInit)=>{
    if(init?.method==="POST")return Response.json({error:"Unauthorized"},{status:401});
    if(++reads===2)return Response.json({error:"Unauthorized"},{status:401});
    return Response.json(catalog);
  });
  vi.stubGlobal("fetch",fetchMock);
  Object.defineProperty(HTMLElement.prototype,"scrollIntoView",{configurable:true,value:vi.fn()});
  try {
    await mount();
    await click(screen.getByRole("button",{name:"Episodes"}));
    await click(screen.getByRole("button",{name:"Edit Existing தமிழ் audio"}));
    fireEvent.change(screen.getByLabelText("Title"),{target:{value:"Unsaved தமிழ்"}});
    await click(screen.getByRole("button",{name:"Save changes"}));
    expect(screen.getByRole("alert")).toHaveTextContent(/sign in again in another tab/);
    expect(screen.getByLabelText("Title")).toHaveValue("Unsaved தமிழ்");
    expect(screen.getByRole("button",{name:"Save changes"})).toBeDisabled();
    const mutation=fetchMock.mock.calls.find(([,init])=>init?.method==="POST")?.[1];
    expect(JSON.parse(String(mutation?.body)).data).toMatchObject({title:"Unsaved தமிழ்",b2AudioKey:song.b2AudioKey,audioUrl:song.audioUrl});
    await click(screen.getByRole("button",{name:"Refresh library"}));
    expect(screen.getByRole("button",{name:"Save changes"})).toBeDisabled();
    await click(screen.getByRole("button",{name:"Refresh library"}));
    expect(screen.getByRole("button",{name:"Save changes"})).toBeEnabled();
    expect(screen.getByLabelText("Title")).toHaveValue("Unsaved தமிழ்");
    expect(fetchMock.mock.calls.filter(([,init])=>init?.method==="POST")).toHaveLength(1);
    expect(fetchMock.mock.calls.every(([url])=>url==="/api/admin/content")).toBe(true);
    // Allow mounted React/focus timers to finish; request deadlines must be gone.
    await tick(100);
    expect(vi.getTimerCount()).toBe(0);
  } finally { Reflect.deleteProperty(HTMLElement.prototype,"scrollIntoView"); }
});

it("ambiguous reorder keeps existing order, announces uncertainty, and never automatically repeats PATCH",async()=>{
  const next={...song,id:"e2",title:"Second audio",order:2};
  const initial={...catalog,episode:[song,next]};
  const fetchMock=vi.fn(async(_url:string,init?:RequestInit)=>init?.method==="PATCH"?new Promise<Response>(()=>{}):Response.json(initial));
  vi.stubGlobal("fetch",fetchMock);
  await mount();await click(screen.getByRole("button",{name:"Episodes"}));
  await click(screen.getByRole("button",{name:"Move Second audio up"}));
  await tick(ADMIN_CONTENT_WAIT_MS.mutation);
  expect(screen.getByRole("alert")).toHaveTextContent(/change may have completed/);
  expect(screen.getByRole("button",{name:"Move Second audio up"})).toBeDisabled();
  expect(screen.getByRole("button",{name:"Edit Existing தமிழ் audio"})).toBeVisible();
  expect(screen.getByRole("button",{name:"Edit Second audio"})).toBeVisible();
  await click(screen.getByRole("button",{name:"Refresh library"}));
  expect(screen.getByRole("button",{name:"Move Second audio up"})).toBeEnabled();
  expect(fetchMock.mock.calls.filter(([,init])=>init?.method==="PATCH")).toHaveLength(1);
  expect(vi.getTimerCount()).toBe(0);
});
