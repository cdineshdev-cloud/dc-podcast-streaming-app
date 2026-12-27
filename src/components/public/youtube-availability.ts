"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { YoutubeAvailability } from "@/lib/youtube-link";
const unavailable: YoutubeAvailability = { visible: false, available: false };
const initial: YoutubeAvailability = { ...unavailable, checking: true };
export function useYoutubeAvailability(enabled: boolean, interval = 20_000, onUnavailable?: () => void) {
  const [status, setStatus] = useState<YoutubeAvailability>(initial);
  const refreshRef = useRef<() => void>(()=>{});
  const refresh = useCallback(()=>refreshRef.current(),[]);
  useEffect(() => {
    if (!enabled) return;
    let alive = true, controller: AbortController | null = null;
    let lastVisible:boolean|undefined;
    const check = async (force=false) => {
      if (document.visibilityState !== "visible" || (controller && !force)) return;
      controller?.abort();
      const current = new AbortController();
      controller = current;
      const timeout = window.setTimeout(() => current.abort(), 18_000);
      const interrupted=()=>{
        if(!alive||controller!==current)return;
        onUnavailable?.();
        // Preserve a known visible tab on temporary transport errors, but
        // stop and disallow playback until the server confirms access again.
        setStatus({visible:lastVisible??true,available:false,checking:false,connectionError:true});
      };
      try {
        const response=await fetch("/api/youtube",{cache:"no-store",signal:current.signal,credentials:"omit"});
        const value=await response.json();
        if(!alive||controller!==current)return;
        if(!response.ok||typeof value.visible!=="boolean"||typeof value.available!=="boolean"){interrupted();return;}
        lastVisible=value.visible;
        if(!value.visible||!value.available)onUnavailable?.();
        setStatus(value.visible?{visible:true,available:value.available,checking:false,...(typeof value.contact==="string"?{contact:value.contact}:{})}:{...unavailable,checking:false});
      }catch{interrupted();}
      finally{window.clearTimeout(timeout);if(controller===current)controller=null;}
    };
    refreshRef.current=()=>{setStatus(previous=>({...previous,checking:true}));void check(true);};
    const checkVisible=()=>{if(document.visibilityState==="visible")void check(true);};
    const timer=window.setInterval(()=>void check(),interval);
    document.addEventListener("visibilitychange",checkVisible);
    void check();
    return()=>{alive=false;controller?.abort();refreshRef.current=()=>{};window.clearInterval(timer);document.removeEventListener("visibilitychange",checkVisible);};
  },[enabled,interval,onUnavailable]);
  return {...(enabled?status:unavailable),refresh};
}

