// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { AdminDashboard } from "@/components/admin/admin-dashboard";
import { UPLOAD_WAIT_MS } from "@/lib/admin-upload-request";

afterEach(()=>{cleanup();vi.useRealTimers();vi.unstubAllGlobals()});

it("ambiguous B2 finish unlocks Admin, keeps exact selected audio/title, and never cancels, retries or posts metadata",async()=>{
  vi.useFakeTimers();
  const playlist={id:"p1",title:"Synthetic playlist",description:"Test",status:"published",order:1,podcastId:"fixture"};
  const calls:string[]=[];
  const fetchMock=vi.fn(async(url:string,init?:RequestInit)=>{
    const step=new URL(url,"https://synthetic.invalid").searchParams.get("action");
    calls.push(step??url);
    if(url==="/api/admin/content"){
      if(init?.method==="POST")throw Error("Unexpected metadata write");
      return Response.json({category:[],podcast:[],playlist:[playlist],episode:[]});
    }
    if(url==="/api/admin/upload-signature")return Response.json({provider:"b2-relay"});
    if(step==="start")return Response.json({job:"b640090d-a209-4da1-ad53-de13b336e924",chunkBytes:1024});
    if(step==="chunk")return Response.json({ok:true});
    if(step==="finish")return new Promise<Response>(()=>{});
    throw Error("Unexpected call "+url);
  });
  vi.stubGlobal("fetch",fetchMock);
  const NativeFormData=FormData;
  // JSDOM's synthetic FileList is not copied by its FormData constructor.
  vi.stubGlobal("FormData",vi.fn(function(formElement?:HTMLFormElement){
    const data=new NativeFormData(formElement);
    const audio=formElement?.querySelector<HTMLInputElement>('input[name="audioFile"]')?.files?.[0];
    if(audio)data.set("audioFile",audio);
    return data;
  }));
  await act(async()=>{render(createElement(AdminDashboard,{email:"test@example.invalid"}));});
  fireEvent.click(screen.getByRole("button",{name:"Episodes"}));
  fireEvent.change(screen.getByLabelText("Title"),{target:{value:"Unsaved audio lesson"}});
  const input=screen.getByLabelText("Audio file") as HTMLInputElement;
  const selected=new File(["synthetic"],"fixture.wav",{type:"audio/wav"});
  fireEvent.change(input,{target:{files:[selected]}});
  // Native required-file constraint is not updated by JSDOM’s synthetic FileList.
  // Submit the mounted form event after supplying its selected file above.
  await act(async()=>{fireEvent.submit(input.closest("form")!);});
  expect(calls).toEqual(["/api/admin/content","/api/admin/upload-signature","start","chunk","finish"]);
  expect(screen.getByRole("button",{name:"Saving…"})).toBeDisabled();
  expect(screen.getByRole("progressbar",{name:"Audio upload"})).toHaveAttribute("aria-valuenow","95");
  await act(async()=>{await vi.advanceTimersByTimeAsync(UPLOAD_WAIT_MS.finish);});
  expect(screen.getByRole("alert")).toHaveTextContent(/audio upload may have completed, but details were not saved/);
  expect(screen.getByRole("button",{name:"Create episode"})).toBeEnabled();
  expect(screen.queryByRole("progressbar",{name:"Audio upload"})).not.toBeInTheDocument();
  expect(screen.getByLabelText("Title")).toHaveValue("Unsaved audio lesson");
  expect(screen.getByLabelText("Audio file")).toBe(input);
  expect(input.files?.[0]).toBe(selected);
  expect(calls).toEqual(["/api/admin/content","/api/admin/upload-signature","start","chunk","finish"]);
  expect(vi.getTimerCount()).toBe(0);
});
