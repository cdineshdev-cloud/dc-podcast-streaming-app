"use client";
import { Play, Pause, SkipBack, SkipForward, RotateCcw, RotateCw, Maximize, Maximize2, Minimize, Volume2, VolumeX, X } from "lucide-react";
import { registerYoutubeStop } from "@/lib/media-focus";
import { formatTime, formatDate } from "@/lib/format";
import { rememberYoutubePosition, youtubeWatchUrl } from "@/lib/youtube-link";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { makeStudyDesktopPodState, type StudyDesktopPlayerCommand, type StudyDesktopVideoState } from "@/lib/study-desktop-embed";
import { setVideoRemote } from "@/lib/youtube-remote";
import { CopyLink, PlaybackStrip } from "@/components/player/watch-ui";

type ApiPlayer = {
  playVideo():void; pauseVideo():void; seekTo(seconds:number, allowSeekAhead:boolean):void;
  getPlayerState():number; getCurrentTime():number; getDuration():number;
  getPlaybackRate():number; getAvailablePlaybackRates():number[]; setPlaybackRate(rate:number):void;
  mute():void; unMute():void; isMuted():boolean; destroy():void;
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
  const tick=()=>{if(w.YT?.Player){resolve(w.YT);return;}if(typeof window==="undefined"||w.closed||Date.now()>=deadline){reject(new Error("YouTube controls unavailable"));return;}w.setTimeout(tick,100);};
  tick();
 }).catch(error=>{apiPromise=null;throw error;});
 return apiPromise;
}
const empty=(title:string):StudyDesktopVideoState=>({...makeStudyDesktopPodState({playing:false,current:{id:"video",title},queue:[],currentTime:0,duration:0}),type:"study-desktop-pod-video-state",rate:1,rates:[],playbackEpoch:0});
type Props={id:string;title:string;short?:boolean;channel?:string;publishedAt?:string;resumeSeconds:number;playWhenVisible?:boolean;remote:boolean;canPrevious:boolean;canNext:boolean;dockWidth?:number;onAdjacent:(step:number)=>void;onPlaybackIntent?:(playing:boolean)=>void;onExpand:()=>void;onClose:()=>void};
export function OfficialYoutubePlayer(props:Props){
 const container=useRef<HTMLDivElement>(null), api=useRef<ApiPlayer|null>(null), commandRef=useRef<(c:StudyDesktopPlayerCommand)=>void>(()=>{});
 const latest=useRef(props);useEffect(()=>{latest.current=props;},[props]);
 const [state,setState]=useState(()=>empty(props.title));const [ready,setReady]=useState(false);const [muted,setMuted]=useState(false);const [notice,setNotice]=useState("");const [fullscreen,setFullscreen]=useState(false);const [retryState,setRetryState]=useState({id:props.id,count:0});const retryCount=retryState.id===props.id?retryState.count:0;
 useEffect(()=>{const update=()=>setFullscreen(!!container.current?.contains(document.fullscreenElement));document.addEventListener("fullscreenchange",update);update();return()=>document.removeEventListener("fullscreenchange",update);},[]);
 async function toggleFullscreen(){const frame=container.current?.querySelector("iframe");if(!frame)return;try{if(document.fullscreenElement===frame){await document.exitFullscreen();return;}if(typeof frame.requestFullscreen==="function"&&document.fullscreenEnabled){await frame.requestFullscreen();return;}setNotice("Use the full screen control in the official YouTube player.");}catch{setNotice("Full screen is unavailable in this browser. Use the official player control.");}}
 function toggleMute(){if(!api.current)return;try{if(api.current.isMuted?.()){api.current.unMute();setMuted(false);}else{api.current.mute();setMuted(true);}}catch{}}
 useEffect(()=>{
  const host=container.current;if(!host)return;
  let disposed=false, retryTimer:number|undefined, player:ApiPlayer|null=null, connected=false, failed=false, frameVisible=false, timer:number|undefined;
  let lastSaved=-1, observedPlayback=false, fullyVisible=false, autoplayAttempted=false, resumeAfterVisibility=false, visibilitySuspended=false, lastVisiblePlaying=Boolean(props.playWhenVisible);
  // A nonsecret, ephemeral playback-instance marker prevents queued host
  // commands for a previous video affecting the next one.
  const playbackEpoch=crypto.getRandomValues(new Uint32Array(1))[0] || 1;
  const frame=document.createElement("iframe");frame.title=props.title;
  const url=new URL("https://www.youtube.com/embed/"+props.id);url.searchParams.set("autoplay","0");url.searchParams.set("playsinline","1");url.searchParams.set("enablejsapi","1");url.searchParams.set("origin",window.location.origin);
  if(props.resumeSeconds>=1)url.searchParams.set("start",String(Math.floor(props.resumeSeconds)));
  frame.src=url.href;frame.setAttribute("referrerpolicy","strict-origin-when-cross-origin");frame.setAttribute("allow","autoplay; encrypted-media; fullscreen; picture-in-picture");frame.setAttribute("allowfullscreen","");
  host.append(frame);
  const visible=()=>!disposed&&(frameVisible||document.fullscreenElement===frame)&&document.visibilityState==="visible"&&frame.isConnected&&frame.getBoundingClientRect().width>=200&&frame.getBoundingClientRect().height>=200;
  const savePosition=()=>{
   if(!connected||!player)return;
   try {
    const time=player.getCurrentTime(), raw=player.getPlayerState();
    if(raw===1||time>0)observedPlayback=true;
    if(!observedPlayback||!Number.isFinite(time)||time<0)return;
    const second=raw===0?0:Math.floor(time);
    if(second!==lastSaved){rememberYoutubePosition(props.id,second);lastSaved=second;}
   }catch{/* Player can disappear during page shutdown. */}
  };
  const report=()=>{
   if(disposed||!connected||!player)return;
   try{
    const p=latest.current, raw=player.getPlayerState(), duration=player.getDuration(), rate=player.getPlaybackRate();
    const rates=[...new Set(player.getAvailablePlaybackRates().filter(n=>Number.isFinite(n)&&n>=.25&&n<=4))].sort((a,b)=>a-b).slice(0,16);
    const next:StudyDesktopVideoState={...makeStudyDesktopPodState({current:{id:p.id,title:p.title},queue:[],playing:raw===1,loading:raw===3,failed,currentTime:player.getCurrentTime(),duration}),type:"study-desktop-pod-video-state",playbackEpoch,canPrevious:p.canPrevious,canNext:p.canNext,rate:Number.isFinite(rate)&&rate>=.25&&rate<=4?rate:1,rates};
    setMuted(Boolean(player.isMuted?.()));
    savePosition();setState(next);
    // Native pause events after the page becomes hidden must not erase the
    // user's last visible playback intent. Nothing plays while hidden.
    if(document.visibilityState==="visible" && !visibilitySuspended && (raw===0||raw===1||raw===2)){lastVisiblePlaying=raw===1;p.onPlaybackIntent?.(lastVisiblePlaying);}
    if(p.remote)setVideoRemote(visible()?{state:next,command:c=>commandRef.current(c)}:null);
   }catch{/* Native iframe controls remain available. */}
  };
  const tryVisibleAutoplay=()=>{
   if(!props.playWhenVisible||autoplayAttempted||!connected||!player||!fullyVisible||!visible())return;
   autoplayAttempted=true;
   try{player.playVideo();}catch{setNotice("Tap Play to start the video.");}
  };
  const observer=new IntersectionObserver(([entry])=>{
   frameVisible=entry.isIntersecting&&entry.intersectionRatio>=.5;
   fullyVisible=entry.isIntersecting&&entry.intersectionRatio>=.99;
   if(!frameVisible&&document.fullscreenElement!==frame){
    // Moving an approved iframe from the watch view to the visible dock may
    // briefly cross the viewport boundary. Pause while not visible, but keep
    // the user's prior play intent instead of treating this as their pause.
    if(!visibilitySuspended&&connected&&player){
     try{const raw=player.getPlayerState();resumeAfterVisibility=raw===1||(raw===3&&lastVisiblePlaying);visibilitySuspended=true;}catch{}
    }
    try{player?.pauseVideo();}catch{}
    if(props.remote)setVideoRemote(null);
   }else{
    if(visibilitySuspended&&fullyVisible&&visible()&&connected&&player){
     const shouldResume=resumeAfterVisibility;
     resumeAfterVisibility=false;visibilitySuspended=false;
     if(shouldResume){try{player.playVideo();}catch{setNotice("Tap Play in the official video player.");}}
    }
    tryVisibleAutoplay();report();
   }
  },{threshold:[.5,.99]});observer.observe(frame);
  commandRef.current=c=>{
   if(!connected||!player||!visible())return;
   try{
    switch(c.action){
     case "play":resumeAfterVisibility=false;visibilitySuspended=false;player.playVideo();break;
     case "pause":resumeAfterVisibility=false;visibilitySuspended=false;player.pauseVideo();break;
     case "seek":{const duration=player.getDuration();if(Number.isFinite(duration)&&duration>0)player.seekTo(Math.max(0,Math.min(c.seconds,duration)),true);break;}
     case "speed":if(player.getAvailablePlaybackRates().includes(c.rate))player.setPlaybackRate(c.rate);break;
     case "previous":if(latest.current.canPrevious)latest.current.onAdjacent(-1);break;
     case "next":if(latest.current.canNext)latest.current.onAdjacent(1);break;
    }
   }catch{setNotice("Use the controls in the official YouTube player.");}
   report();
  };
  void loadApi().then(YT=>{if(disposed)return;player=new YT.Player(frame,{events:{
   onReady:event=>{if(disposed)return;player=event.target;api.current=player;connected=true;setReady(true);setNotice("");tryVisibleAutoplay();report();timer=window.setInterval(report,500);},
   onStateChange:report,onPlaybackRateChange:report,
   onError:()=>{if(retryCount<2){setNotice("Preparing YouTube playback…");retryTimer=window.setTimeout(()=>{if(!disposed)setRetryState(s=>({id:props.id,count:(s.id===props.id?s.count:0)+1}));},2500);return;}failed=true;setNotice("This video cannot be played here. Open it on YouTube.");report();},
   onAutoplayBlocked:()=>{setNotice("Tap Play in the official video player to start.");report();}
  }});}).catch(()=>{if(!disposed)setNotice("Use the controls in the official YouTube player.");});
  const stop=()=>{
   if(disposed)return;
   savePosition();disposed=true;
   // Tear down the actual iframe before another media source can play.
   try{player?.pauseVideo();}catch{}observer.disconnect();window.clearInterval(timer);window.clearTimeout(retryTimer);
   commandRef.current=()=>{};api.current=null;if(props.remote)setVideoRemote(null);
   try{player?.destroy();}catch{}frame.remove();
  };
  const unregister=registerYoutubeStop(stop);
  return()=>{unregister();stop();};
 },[props.id,props.title,props.remote,props.resumeSeconds,props.playWhenVisible,retryCount]);
 function send(action:"play"|"pause"|"previous"|"next"){commandRef.current({type:"study-desktop-pod-command",v:1,action});}
 const format=formatTime;
 const seekBy=(delta:number)=>commandRef.current({type:"study-desktop-pod-command",v:1,action:"seek",seconds:Math.max(0,state.elapsedSeconds+delta)});
 const width = props.dockWidth ?? 224;
 const dockTier = width >= 292 ? 3 : width >= 236 ? 2 : 1;
 const dockIconSize = dockTier === 3 ? 16 : dockTier === 2 ? 17 : 19;
 const dockDuration = state.durationSeconds ?? 0;
 const dockPct = dockDuration > 0 ? Math.min(100, Math.max(0, (state.elapsedSeconds / dockDuration) * 100)) : 0;
 return <><div className="youtube-official-frame" ref={container}/>{!props.short&&<>
 <div className="youtube-now-copy"><h2>{props.title}</h2><span>{props.channel?props.channel+" · ":""}{props.publishedAt&&Number.isFinite(Date.parse(props.publishedAt))?formatDate(props.publishedAt)+" · ":""}YouTube</span></div>
 {ready&&state.canSeek&&state.durationSeconds!==null&&<div className="youtube-progress"><input type="range" aria-label="Seek YouTube playback" min={0} max={state.durationSeconds} value={state.elapsedSeconds} onChange={e=>commandRef.current({type:"study-desktop-pod-command",v:1,action:"seek",seconds:Number(e.target.value)})}/><div><span>{format(state.elapsedSeconds)}</span><span>−{format(Math.max(0,state.durationSeconds-state.elapsedSeconds))}</span></div></div>}
 <div className="youtube-player-controls" role="group" aria-label="YouTube playback controls">
 <div className="youtube-transport">
 <button aria-label="Previous" title="Previous video" disabled={!ready||!props.canPrevious} onClick={()=>send("previous")}><SkipBack /></button>
 <button aria-label="Rewind 10 seconds" title="Rewind 10 seconds" disabled={!ready||!state.canSeek} onClick={()=>seekBy(-10)}><RotateCcw /></button>
 <button className="youtube-primary-play" aria-label={state.playing?"Pause":"Play"} title={state.playing?"Pause":"Play"} disabled={!ready} onClick={()=>send(state.playing?"pause":"play")}>{state.playing?<Pause />:<Play />}</button>
 <button aria-label="Forward 10 seconds" title="Forward 10 seconds" disabled={!ready||!state.canSeek} onClick={()=>seekBy(10)}><RotateCw /></button>
 <button aria-label="Next" title="Next video" disabled={!ready||!props.canNext} onClick={()=>send("next")}><SkipForward /></button>
 </div>
 <div className="youtube-player-options">
 {ready&&state.rates.length>0&&<label>Speed <select aria-label="YouTube playback speed" value={state.rate} onChange={e=>commandRef.current({type:"study-desktop-pod-command",v:1,action:"speed",rate:Number(e.target.value)})}>{state.rates.map(rate=><option key={rate} value={rate}>{rate}×</option>)}</select></label>}
 {youtubeWatchUrl(props.id) && <CopyLink url={youtubeWatchUrl(props.id)!}/>}
 <button type="button" aria-pressed={fullscreen} aria-label={fullscreen?"Exit full screen":"Full screen"} onClick={()=>void toggleFullscreen()}>{fullscreen?<Minimize size={19}/>:<Maximize size={19}/>}<span>{fullscreen?"Exit full screen":"Full screen"}</span></button>
 </div></div>
 <div className="youtube-dock-transport" role="group" aria-label="Mini video controls" data-pip-tier={dockTier}>
 {ready&&state.canSeek&&state.durationSeconds!==null&&<div className="player-progress pod-mac-pip-progress"><span>{format(state.elapsedSeconds)}</span><input type="range" className="apple-slider pod-2027-slider" aria-label="Seek YouTube mini player" min={0} max={state.durationSeconds} value={state.elapsedSeconds} style={{ "--apple-slider-pct": `${dockPct}%` } as CSSProperties} onChange={e=>commandRef.current({type:"study-desktop-pod-command",v:1,action:"seek",seconds:Number(e.target.value)})}/><span>−{format(Math.max(0,state.durationSeconds-state.elapsedSeconds))}</span></div>}
 <div className="pod-mac-pip-icons">
 {dockTier>=3&&<button type="button" aria-label="Rewind 10 seconds" title="Rewind 10s" disabled={!ready||!state.canSeek} onClick={()=>seekBy(-10)}><RotateCcw size={dockIconSize} strokeWidth={1.65}/><small>10</small></button>}
 <button type="button" className="primary-control" aria-label={state.playing?"Pause":"Play"} title={state.playing?"Pause":"Play"} disabled={!ready} onClick={()=>send(state.playing?"pause":"play")}>{state.playing?<Pause size={dockIconSize} strokeWidth={1.65}/>:<Play size={dockIconSize} strokeWidth={1.65}/>}</button>
 {dockTier>=3&&<button type="button" aria-label="Forward 10 seconds" title="Forward 10s" disabled={!ready||!state.canSeek} onClick={()=>seekBy(10)}><RotateCw size={dockIconSize} strokeWidth={1.65}/><small>10</small></button>}
 <button type="button" className="pod-mac-pip-expand" aria-label="Open Now Playing" title="Expand video" onClick={props.onExpand}><Maximize2 size={dockIconSize} strokeWidth={1.65}/></button>
 {dockTier>=2&&<button type="button" aria-label={muted?"Unmute":"Mute"} title={muted?"Unmute":"Mute"} disabled={!ready} onClick={toggleMute}>{muted?<VolumeX size={dockIconSize} strokeWidth={1.65}/>:<Volume2 size={dockIconSize} strokeWidth={1.65}/>}</button>}
 <button type="button" aria-label="Close player" title="Close video" onClick={props.onClose}><X size={dockIconSize} strokeWidth={1.65}/></button>
 </div>
 <PlaybackStrip elapsed={state.elapsedSeconds} duration={state.durationSeconds ?? 0}/>
 </div></>}{notice&&<p role="status">{notice}</p>}</>;
}
