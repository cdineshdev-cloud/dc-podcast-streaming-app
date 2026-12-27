"use client";

import { Link2 } from "lucide-react";
import { useRef, useState, type TouchEvent } from "react";

export function CopyLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setManual(false);
    } catch {
      setCopied(false);
      setManual(true);
    }
  }
  return <div className="pod-copy-link">
    <button type="button" onClick={() => void copy()} aria-label="Copy link"><Link2 aria-hidden="true" size={19}/><span>Copy link</span></button>
    {copied && <span role="status" className="pod-copy-status">Link copied</span>}
    {manual && <input className="pod-manual-link" aria-label="Link to copy" readOnly value={url} onFocus={event=>event.target.select()}/>}
  </div>;
}

export function PlaybackStrip({ elapsed, duration }: { elapsed: number; duration: number }) {
  const percent = Number.isFinite(elapsed) && Number.isFinite(duration) && duration > 0 ? Math.max(0, Math.min(100, elapsed / duration * 100)) : 0;
  return <div className="pod-playback-strip" aria-hidden="true"><span style={{width: percent + "%"}}/></div>;
}

// Handle is deliberately restricted to the header, never the media or seek bar.
export function useMinimizeSwipe(minimize: () => void, enabled = true) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart(event: TouchEvent<HTMLElement>) {
      if (!enabled || event.touches.length !== 1 || (event.target instanceof HTMLElement && event.target.closest("button, input, a, select"))) { start.current=null; return; }
      start.current={x: event.touches[0].clientX,y:event.touches[0].clientY};
    },
    onTouchCancel() { start.current=null; },
    onTouchEnd(event: TouchEvent<HTMLElement>) {
      const point=start.current; start.current=null;
      const end=event.changedTouches[0];
      if(enabled && point && end && end.clientY-point.y>64 && Math.abs(end.clientX-point.x)<48) minimize();
    }
  };
}
