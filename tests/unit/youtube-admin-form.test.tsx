// @vitest-environment jsdom
import {act,cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {AdminDashboard} from "@/components/admin/admin-dashboard";
const mock=vi.hoisted(()=>({authorize:vi.fn(),prepare:vi.fn(),upload:vi.fn()}));
vi.mock("@/lib/youtube-admin-upload",()=>({authorizeYoutubeUpload:mock.authorize,uploadYoutubeUnlisted:mock.upload}));
vi.mock("@/lib/youtube-audio-video",()=>({assertYoutubeFile:vi.fn(),prepareYoutubeVideo:mock.prepare}));
const catalog={category:[],podcast:[],playlist:[{id:"p1",title:"Fixture playlist",description:"Fixture",status:"published",order:1,podcastId:"pod"}],episode:[]};
beforeEach(()=>{
  vi.resetAllMocks();mock.authorize.mockResolvedValue("memory-only-fixture-token");
  mock.prepare.mockResolvedValue(new File(["mp4"],"pod.mp4",{type:"video/mp4"}));
  mock.upload.mockResolvedValue("synthetic01");
  class AudioFixture {
    duration=120;onloadedmetadata:(()=>void)|null=null;onerror:(()=>void)|null=null;preload="";
    set src(_:string){void Promise.resolve().then(()=>this.onloadedmetadata?.())}
    removeAttribute(){}
  }
  vi.stubGlobal("Audio",AudioFixture);
  vi.stubGlobal("URL",class extends URL {static createObjectURL(){return "blob:fixture";}static revokeObjectURL(){}});
});
afterEach(()=>{cleanup();vi.unstubAllGlobals()});
async function mount(){
  await act(async()=>{render(<AdminDashboard email="fixture@example.invalid"/>);});
  fireEvent.click(screen.getByRole("button",{name:"Episodes"}));
  fireEvent.change(screen.getByLabelText("Audio storage"),{target:{value:"youtube"}});
  fireEvent.change(screen.getByLabelText("Title"),{target:{value:"Own podcast"}});
  const input=screen.getByLabelText("Audio or video file") as HTMLInputElement;
  const audio=new File(["user-owned fixture"],"lesson.mp3",{type:"audio/mpeg"});
  fireEvent.change(input,{target:{files:[audio]}});
  return {form:input.closest("form")!,audio};
}
it("requires explicit consent and keeps the selected file when upload is unauthorized",async()=>{
  const fetcher=vi.fn().mockResolvedValue(Response.json(catalog));vi.stubGlobal("fetch",fetcher);
  const {form}=await mount();
  await act(async()=>{fireEvent.submit(form)});
  expect(screen.getByRole("alert")).toHaveTextContent("Confirm that you can upload");
  expect(mock.upload).not.toHaveBeenCalled();
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("converts and uploads exactly once then saves the actual video ID; processing retry never reuploads",async()=>{
  let mutations=0;
  const fetcher=vi.fn(async(url:string,init?:RequestInit)=>{
    if(url==="/api/admin/content"&&init?.method==="POST"){
      mutations++;
      return mutations===1?Response.json({error:"YouTube has not confirmed an embeddable Unlisted video yet."},{status:409}):Response.json({ok:true,id:"episode"});
    }
    if(url==="/api/admin/content")return Response.json(catalog);
    throw Error("Unexpected request: "+url);
  });
  vi.stubGlobal("fetch",fetcher);
  const {form,audio}=await mount();
  fireEvent.click(screen.getByLabelText(/I own or have permission/));
  fireEvent.click(screen.getByLabelText(/This video is not made for kids/));
  await act(async()=>{fireEvent.click(screen.getByRole("button",{name:"Connect YouTube"}))});
  await act(async()=>{fireEvent.submit(form)});
  expect(screen.getByRole("alert")).toHaveTextContent("YouTube has not confirmed");
  expect(mock.prepare).toHaveBeenCalledTimes(1);
  expect(mock.prepare.mock.calls[0][0]).toBe(audio);
  expect(mock.upload).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("link",{name:"Open video"})).toHaveAttribute("href","https://www.youtube.com/watch?v=synthetic01");
  await act(async()=>{fireEvent.submit(form)});
  expect(screen.getByText("Content created.")).toBeVisible();
  expect(mock.upload).toHaveBeenCalledTimes(1);
  expect(mutations).toBe(2);
  for(const [,init] of fetcher.mock.calls.filter(([,options])=>options?.method==="POST")){
    const data=JSON.parse(String(init?.body)).data;
    expect(data).toMatchObject({youtubeVideoId:"synthetic01",audioUrl:"",format:"youtube",duration:120});
    expect(JSON.stringify(data)).not.toContain("memory-only-fixture-token");
  }
});
