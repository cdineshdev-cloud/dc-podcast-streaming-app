// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AdminDashboard } from "@/components/admin/admin-dashboard";

const playlist={id:"p1",title:"Synthetic playlist",description:"Synthetic",status:"draft",order:1,podcastId:"fixture"};
const original={id:"e1",title:"Existing Tamil audio",description:"Synthetic",status:"draft",order:1,playlistId:"p1",podcastId:"fixture",audioUrl:"/api/audio/e1?v=old",b2AudioKey:"pod/audio/old.m4a",format:"m4a",episodeNumber:1};
const catalog={category:[],podcast:[],playlist:[playlist],episode:[original]};
let providerCalls = vi.fn<() => void>();
beforeEach(()=>{
  const NativeFormData=FormData;
  // JSDOM does not include synthetic FileList selections in native FormData.
  // Mirror actual browser selection without mocking the form submission logic.
  vi.stubGlobal("FormData",vi.fn(function(formElement?:HTMLFormElement){
    const data=new NativeFormData(formElement);
    for(const name of ["audioFile","coverFile"]){
      const file=formElement?.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.files?.[0];
      if(file)data.set(name,file);
    }
    return data;
  }));
  providerCalls=vi.fn<() => void>();
  class SyntheticXHR { constructor(){providerCalls();throw Error("Unexpected provider transfer");} }
  vi.stubGlobal("XMLHttpRequest",SyntheticXHR);
});
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks()});
async function mount(){
  await act(async()=>{render(createElement(AdminDashboard,{email:"fixture@example.invalid"}));});
  fireEvent.click(screen.getByRole("button",{name:"Episodes"}));
}
function selectFile(label:string,file:File){
  const input=screen.getByLabelText(label) as HTMLInputElement;
  fireEvent.change(input,{target:{files:[file]}});
  return input;
}
async function submit(input:HTMLInputElement){
  // JSDOM's synthetic FileList doesn't update native required-file validity,
  // so dispatch the actual mounted form submit event with the selected File.
  await act(async()=>{fireEvent.submit(input.closest("form")!);});
}

it.each([{name:"recording.aiff",type:"audio/aiff"},{name:"recording.amr",type:"audio/amr"}])("rejects unsupported B2 $name before any cover/signature/metadata transfer and retains selections",async({name,type})=>{
  const fetchMock=vi.fn(async(url:string,init?:RequestInit)=>{
    if(url==="/api/admin/content" && !init?.method)return Response.json(catalog);
    throw Error("Unexpected outbound request "+url);
  });
  vi.stubGlobal("fetch",fetchMock);
  await mount();
  fireEvent.change(screen.getByLabelText("Title"),{target:{value:"Unsaved தமிழ் title"}});
  const selected=new File(["synthetic"],name,{type}),cover=new File(["synthetic"],"cover.png",{type:"image/png"});
  const audioInput=selectFile("Audio file",selected),coverInput=selectFile("Cover image",cover);
  await submit(audioInput);
  expect(screen.getByRole("alert")).toHaveTextContent(/Backblaze B2 supports MP3.*WEBM/);
  expect(screen.getByRole("button",{name:"Create episode"})).toBeEnabled();
  expect(screen.getByLabelText("Title")).toHaveValue("Unsaved தமிழ் title");
  expect(screen.getByLabelText("Audio file")).toBe(audioInput);
  expect(screen.getByLabelText("Cover image")).toBe(coverInput);
  expect(audioInput.files?.[0]).toBe(selected);expect(coverInput.files?.[0]).toBe(cover);
  expect(fetchMock.mock.calls.map(([url])=>url)).toEqual(["/api/admin/content"]);
  expect(providerCalls).not.toHaveBeenCalled();
});

it.each([{name:"lecture.M4A",type:"audio/mp4",provider:"b2"},{name:"lecture.aiff",type:"audio/aiff",provider:"cloudinary"}])("allows $provider $name through B2-specific preflight without changing provider choice",async({name,type,provider})=>{
  const fetchMock=vi.fn(async(url:string,init?:RequestInit)=>{
    if(url==="/api/admin/content" && !init?.method)return Response.json(catalog);
    if(url==="/api/admin/upload-signature")return Response.json({error:"Synthetic signature reached."},{status:400});
    throw Error("Unexpected outbound request "+url);
  });
  vi.stubGlobal("fetch",fetchMock);
  await mount();
  fireEvent.change(screen.getByLabelText("Title"),{target:{value:"Unsaved lesson"}});
  fireEvent.change(screen.getByLabelText("Audio storage"),{target:{value:provider}});
  const selected=new File(["synthetic"],name,{type});
  const input=selectFile("Audio file",selected);
  await submit(input);
  expect(screen.getByRole("alert")).toHaveTextContent("Synthetic signature reached.");
  expect(fetchMock.mock.calls.map(([url])=>url)).toEqual(["/api/admin/content","/api/admin/upload-signature"]);
  expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toMatchObject({kind:"audio",filename:name,provider});
  expect(input.files?.[0]).toBe(selected);
  expect(providerCalls).not.toHaveBeenCalled();
});

it("metadata-only edit keeps existing B2 reference without requiring a replacement file",async()=>{
  const fetchMock=vi.fn(async(url:string,init?:RequestInit)=>{
    if(url==="/api/admin/content" && init?.method==="POST")return Response.json({ok:true,id:"e1"});
    if(url==="/api/admin/content" && !init?.method)return Response.json(catalog);
    throw Error("Unexpected outbound request "+url);
  });
  vi.stubGlobal("fetch",fetchMock);
  Object.defineProperty(HTMLElement.prototype,"scrollIntoView",{configurable:true,value:vi.fn()});
  try{
    await mount();
    fireEvent.click(screen.getByRole("button",{name:"Edit Existing Tamil audio"}));
    fireEvent.change(screen.getByLabelText("Title"),{target:{value:"Revised தமிழ் title"}});
    const input=screen.getByLabelText("Replace audio file (optional)") as HTMLInputElement;
    expect(input.files?.length).toBe(0);
    await submit(input);
    expect(screen.getByText("Changes saved.")).toBeVisible();
    const mutation=fetchMock.mock.calls.find(([,init])=>init?.method==="POST")?.[1];
    expect(JSON.parse(String(mutation?.body)).data).toMatchObject({title:"Revised தமிழ் title",b2AudioKey:original.b2AudioKey,audioUrl:original.audioUrl});
    expect(fetchMock.mock.calls.map(([url])=>url)).toEqual(["/api/admin/content","/api/admin/content","/api/admin/content"]);
    expect(providerCalls).not.toHaveBeenCalled();
  }finally{Reflect.deleteProperty(HTMLElement.prototype,"scrollIntoView");}
});
