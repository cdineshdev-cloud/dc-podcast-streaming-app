"use client";
import { useEffect, useRef, useState } from "react";
import { makeStudyDesktopPodState, type StudyDesktopPlayerCommand, type StudyDesktopVideoState } from "@/lib/study-desktop-embed";
import { setVideoRemote } from "@/lib/youtube-remote";

type ApiPlayer = {
  playVideo():void; pauseVideo():void; seekTo(seconds:number, allowSeekAhead:boolean):void;
  getPlayerState():number; getCurrentTime():number; getDuration():number;
  getPlaybackRate():number; getAvailablePlaybackRates():number[]; setPlaybackRate(rate:number):void; destroy():void;
};
type Api = {Player: new (frame:HTMLIFrameElement, options:{events:{onReady:(event:{target:ApiPlayer})=>void;onStateChange:()=>void;onPlaybackRateChange:()=>void;onError:()=>void;onAutoplayBlocked:()=>void}})=>ApiPlayer};
type ApiWindow = Window & {YT?:Api};
let apiPromise:Promise<Api>|null=null;
function loadApi():Promise<Api>{
 const w=window as ApiWindow;
 if(w.YT?.Player)return Promise.resolve(w.YT);
 if(apiPromise)return apiPromise;
 apiPromise=new Promise<Api>((resolve,reject)=>{
  const deadline=Date.now()+10000;
  let script=document.querySelector<HTMLScriptElement>('script[data-pod-youtube-api]');
  if(!script){script=document.createElement("script");script.src="https://www.youtube.com/iframe_api";script.async=true;script.dataset.podYoutubeApi="true";document.head.append(script);}
  const tick=()=>{if(w.YT?.Player){resolve(w.YT);return;}if(Date.now()>=deadline){reject(new Error("YouTube controls unavailable"));return;}window.setTimeout(tick,100);};
  tick();
 }).catch(error=>{apiPromise=null;throw error;});
 return apiPromise;
}
const empty=(title:string):StudyDesktopVideoState=>({...makeStudyDesktopPodState({playing:false,current:{id:"video",title},queue:[],currentTime:0,duration:0}),type:"study-desktop-pod-video-state",rate:1,rates:[]});
type Props={id:string;title:string;remote:boolean;canPrevious:boolean;canNext:boolean;onAdjacent:(step:number)=>void};
export function OfficialYoutubePlayer(props:Props){
 const container=useRef<HTMLDivElement>(null), api=useRef<ApiPlayer|null>(null), commandRef=useRef<(c:StudyDesktopPlayerCommand)=>void>(()=>{});
 const latest=useRef(props);useEffect(()=>{latest.current=props;},[props]);
 const [state,setState]=useState(()=>empty(props.title));const [ready,setReady]=useState(false);const [notice,setNotice]=useState("");const [fullscreen,setFullscreen]=useState(false);
 useEffect(()=>{const update=()=>setFullscreen(!!container.current?.contains(document.fullscreenElement));document.addEventListener("fullscreenchange",update);update();return()=>document.removeEventListener("fullscreenchange",update);},[]);
 async function toggleFullscreen(){const frame=container.current?.querySelector("iframe");if(!frame)return;try{if(document.fullscreenElement===frame){await document.exitFullscreen();return;}if(typeof frame.requestFullscreen==="function"&&document.fullscreenEnabled){await frame.requestFullscreen();return;}setNotice("Use the full screen control in the official YouTube player.");}catch{setNotice("Full screen is unavailable in this browser. Use the official player control.");}}
 useEffect(()=>{
  const host=container.current;if(!host)return;
  let disposed=false, player:ApiPlayer|null=null, connected=false, failed=false, frameVisible=false, timer:number|undefined;
  const frame=document.createElement("iframe");frame.title=props.title;
  const url=new URL("https://www.youtube.com/embed/"+props.id);url.searchParams.set("autoplay","0");url.searchParams.set("playsinline","1");url.searchParams.set("enablejsapi","1");url.searchParams.set("origin",window.location.origin);
  frame.src=url.href;frame.setAttribute("referrerpolicy","strict-origin-when-cross-origin");frame.setAttribute("allow","autoplay; encrypted-media; fullscreen");frame.setAttribute("allowfullscreen","");
  host.append(frame);
  const visible=()=>!disposed&&(frameVisible||document.fullscreenElement===frame)&&document.visibilityState==="visible"&&frame.isConnected&&frame.getBoundingClientRect().width>=200&&frame.getBoundingClientRect().height>=200;
  const report=()=>{
   if(disposed||!connected||!player)return;
   try{
    const p=latest.current, raw=player.getPlayerState(), duration=player.getDuration(), rate=player.getPlaybackRate();
    const rates=[...new Set(player.getAvailablePlaybackRates().filter(n=>Number.isFinite(n)&&n>=.25&&n<=4))].sort((a,b)=>a-b).slice(0,16);
    const next:StudyDesktopVideoState={...makeStudyDesktopPodState({current:{id:p.id,title:p.title},queue:[],playing:raw===1,loading:raw===3,failed,currentTime:player.getCurrentTime(),duration}),type:"study-desktop-pod-video-state",canPrevious:p.canPrevious,canNext:p.canNext,rate:Number.isFinite(rate)&&rate>=.25&&rate<=4?rate:1,rates};
    setState(next);
    if(p.remote)setVideoRemote(visible()?{state:next,command:c=>commandRef.current(c)}:null);
   }catch{/* Native iframe controls remain available. */}
  };
  const observer=new IntersectionObserver(([entry])=>{frameVisible=entry.isIntersecting&&entry.intersectionRatio>=.5;if(!frameVisible&&document.fullscreenElement!==frame){try{player?.pauseVideo();}catch{}if(props.remote)setVideoRemote(null);}else report();},{threshold:[.5]});observer.observe(frame);
  commandRef.current=c=>{
   if(!connected||!player||!visible())return;
   try{
    switch(c.action){
     case "play":player.playVideo();break;
     case "pause":player.pauseVideo();break;
     case "seek":{const duration=player.getDuration();if(Number.isFinite(duration)&&duration>0)player.seekTo(Math.max(0,Math.min(c.seconds,duration)),true);break;}
     case "speed":if(player.getAvailablePlaybackRates().includes(c.rate))player.setPlaybackRate(c.rate);break;
     case "previous":if(latest.current.canPrevious)latest.current.onAdjacent(-1);break;
     case "next":if(latest.current.canNext)latest.current.onAdjacent(1);break;
    }
   }catch{setNotice("Use the controls in the official YouTube player.");}
   report();
  };
  void loadApi().then(YT=>{if(disposed)return;player=new YT.Player(frame,{events:{
   onReady:event=>{if(disposed)return;player=event.target;api.current=player;connected=true;setReady(true);report();timer=window.setInterval(report,500);},
   onStateChange:report,onPlaybackRateChange:report,
   onError:()=>{failed=true;setNotice("This video cannot be played here. Open it on YouTube.");report();},
   onAutoplayBlocked:()=>{setNotice("Tap Play in the official video player to start.");report();}
  }});}).catch(()=>{if(!disposed)setNotice("Use the controls in the official YouTube player.");});
  return()=>{disposed=true;observer.disconnect();window.clearInterval(timer);commandRef.current=()=>{};api.current=null;if(props.remote)setVideoRemote(null);try{player?.destroy();}catch{}frame.remove();};
 },[props.id,props.title,props.remote]);
 function send(action:"play"|"pause"|"previous"|"next"){commandRef.current({type:"study-desktop-pod-command",v:1,action});}
 return <><div className="youtube-official-frame" ref={container}/><div className="youtube-result-actions" role="group" aria-label="YouTube playback controls">
 <button disabled={!ready||!props.canPrevious} onClick={()=>send("previous")}>Previous</button>
 <button disabled={!ready} onClick={()=>send(state.playing?"pause":"play")}>{state.playing?"Pause":"Play"}</button>
 <button disabled={!ready||!props.canNext} onClick={()=>send("next")}>Next</button>
 <button type="button" aria-pressed={fullscreen} onClick={()=>void toggleFullscreen()}>{fullscreen?"Exit full screen":"Full screen"}</button>
 {ready&&state.rates.length>0&&<label>Speed <select aria-label="YouTube playback speed" value={state.rate} onChange={e=>commandRef.current({type:"study-desktop-pod-command",v:1,action:"speed",rate:Number(e.target.value)})}>{state.rates.map(rate=><option key={rate} value={rate}>{rate}×</option>)}</select></label>}
 </div>{ready&&state.canSeek&&state.durationSeconds!==null&&<label>Seek <input type="range" aria-label="Seek YouTube playback" min={0} max={state.durationSeconds} value={state.elapsedSeconds} onChange={e=>commandRef.current({type:"study-desktop-pod-command",v:1,action:"seek",seconds:Number(e.target.value)})}/></label>}{notice&&<p role="status">{notice}</p>}</>;
}
