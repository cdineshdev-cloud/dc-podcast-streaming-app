"use client";

import { useId, useRef, type CSSProperties } from "react";
import { Check, Palette, X } from "lucide-react";
import { podThemes, useTheme, type PodTheme } from "@/components/providers/theme-provider";

const options: Record<PodTheme, { title: string; swatch: [string, string, string] }> = {
  focus: { title: "Focus", swatch: ["#24231f", "#f7de62", "#fff6ca"] },
  light: { title: "Light", swatch: ["#fff", "#1ed760", "#e8efe9"] },
  dark: { title: "Dark", swatch: ["#111612", "#1ed760", "#222c24"] },
  black: { title: "Black", swatch: ["#000000", "#1ed760", "#18181c"] },
  retro: { title: "Retro", swatch: ["#fff3d9", "#ffd35e", "#e783a8"] },
  sketch: { title: "Sketch", swatch: ["#fff", "#242424", "#d6d6d6"] },
  dusk: { title: "Dusk", swatch: ["#302e3b", "#ff947b", "#59649b"] },
  system: { title: "System", swatch: ["#f4f7f4", "#090c0a", "#98a49d"] },
};

export function ThemePicker({ showLabel = false, listener = false }: { showLabel?: boolean; listener?: boolean }) {
  const { theme, setTheme } = useTheme();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  return <>
    <button type="button" aria-label="Choose theme" title="Choose theme" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
      <Palette aria-hidden="true" />{showLabel ? "Theme" : null}
    </button>
    <dialog className="pod-theme-picker" aria-labelledby={titleId} ref={dialog}>
      <header><h2 id={titleId}>Choose theme</h2><button type="button" aria-label="Close theme picker" onClick={() => dialog.current?.close()}><X aria-hidden="true" /></button></header>
      <div className="pod-theme-options">
        {podThemes.map((value) => {
          const option = options[value];
          const colors=listener&&value==="light"?["#f7f7fa","#be1848","#ececf2"]:listener&&value==="dark"?["#18181d","#ff7696","#30303c"]:listener&&value==="black"?["#000000","#ff7696","#18181c"]:listener&&value==="system"?["#f7f7fa","#ff7696","#18181d"]:option.swatch;
          const style = { "--swatch-a": colors[0], "--swatch-b": colors[1], "--swatch-c": colors[2] } as CSSProperties;
          const active = theme === value;
          return <button key={value} type="button" aria-label={option.title} aria-pressed={active} onClick={() => setTheme(value)}>
            <span aria-hidden="true" className="pod-theme-swatch" style={style} />
            <strong>{option.title}</strong>
            {active ? <span aria-hidden="true" className="pod-theme-selected"><Check /> Selected</span> : null}
          </button>;
        })}
      </div>
    </dialog>
  </>;
}

