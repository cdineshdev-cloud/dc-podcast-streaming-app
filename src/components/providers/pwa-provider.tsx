"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";

interface InstallPrompt extends Event {
  prompt(): Promise<{ outcome: "accepted" | "dismissed" }>;
}

const OfflineContext = createContext(false);

export function OfflineBanner({ embedded = false }: { embedded?: boolean } = {}) {
  const offline = useContext(OfflineContext);
  return offline ? <div className="offline-banner" role="status">{embedded ? "Offline · Open Downloads to play saved episodes" : "Offline · Downloads are available"}</div> : null;
}

export function PwaProvider({ children, embedded = false }: { children: React.ReactNode; embedded?: boolean }) {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    let registration:ServiceWorkerRegistration|undefined;
    let lastCheck=0;
    let disposed=false;
    if ("serviceWorker" in navigator) {
      const path = embedded ? "/embed/study-desktop-sw.js" : "/sw.js";
      const scope = embedded ? "/embed/study-desktop" : "/";
      void navigator.serviceWorker.register(path, { scope, updateViaCache: "none" }).then(value=>{
        if(!disposed){registration=value;lastCheck=Date.now();}
      }).catch(() => undefined);
    }
    // Foreground a long-lived installed app: check for new shell code, but
    // never force a reload or delete listener downloads during playback.
    const checkUpdate=()=>{
      if(!registration||!navigator.onLine||document.visibilityState!=="visible"||Date.now()-lastCheck<60_000)return;
      lastCheck=Date.now();void registration.update().catch(()=>undefined);
    };
    const sync = () => {setOffline(!navigator.onLine);checkUpdate();};
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    document.addEventListener("visibilitychange",checkUpdate);
    return () => {disposed=true;document.removeEventListener("visibilitychange",checkUpdate);
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, [embedded]);
  return <OfflineContext.Provider value={offline}>{children}</OfflineContext.Provider>;
}

export function InstallPodButton() {
  const [standalone, setStandalone] = useState(false);
  const [manualFallback, setManualFallback] = useState(false);
  const [manualApple, setManualApple] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const help = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const mode = window.matchMedia("(display-mode: standalone)");
    const sync = () => setStandalone(mode.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
    const installed = () => { setPrompt(null); setStandalone(true); };
    const ready = (event: Event) => { event.preventDefault(); setPrompt(event as InstallPrompt); };
    const frame = requestAnimationFrame(() => {
      sync();
      setManualApple(/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
    });
    mode.addEventListener("change", sync);
    window.addEventListener("beforeinstallprompt", ready);
    window.addEventListener("appinstalled", installed);
    return () => {
      cancelAnimationFrame(frame);
      mode.removeEventListener("change", sync);
      window.removeEventListener("beforeinstallprompt", ready);
      window.removeEventListener("appinstalled", installed);
    };
  }, []);

  useEffect(() => {
    const dialog = help.current;
    if (showHelp && dialog && !dialog.open) dialog.showModal();
  }, [showHelp]);

  async function install() {
    if (!prompt) { setShowHelp(true); return; }
    setInstalling(true);
    try {
      const choice = await prompt.prompt();
      if (choice.outcome === "accepted") setStandalone(true);
      else setManualFallback(true);
    } catch {
      setShowHelp(true);
    } finally {
      setPrompt(null);
      setInstalling(false);
    }
  }

  if (standalone || (!prompt && !manualApple && !manualFallback && !showHelp)) return null;
  return <>
    <button type="button" className="install-pod" aria-label="Install Pod" title="Install Pod" disabled={installing} onClick={() => void install()}><Download aria-hidden="true" /></button>
    <dialog ref={help} className="install-help" aria-labelledby="install-pod-title" onClose={() => setShowHelp(false)}>
      <h2 id="install-pod-title">Install Pod</h2>
      {manualApple ? <p>Open Pod in Safari, tap <strong>Share</strong>, then choose <strong>Add to Home Screen</strong>.</p>
        : <p>Open your browser menu and choose <strong>Install Pod</strong> or <strong>Add to Home screen</strong>, if offered.</p>}
      <form method="dialog"><button type="submit">Done</button></form>
    </dialog>
  </>;
}



