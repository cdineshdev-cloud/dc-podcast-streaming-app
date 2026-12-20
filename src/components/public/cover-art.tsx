import Image from "next/image";
import { Headphones } from "lucide-react";
import type { CSSProperties } from "react";

export function CoverArt({ src, accent, title, size = "card", decorative = false }: { src?: string; accent?: string; title: string; size?: "card" | "hero" | "mini"; decorative?: boolean }) {
  return (
    <div className={`cover-art cover-${size}`} style={{ "--pod-cover-fallback": accent ?? "linear-gradient(135deg,#22c55e,#052e16)" } as CSSProperties} aria-hidden={decorative || undefined} aria-label={decorative ? undefined : `${title} cover art`}>
      {src ? <Image src={src} alt="" fill sizes={size === "mini" ? "56px" : size === "hero" ? "240px" : "220px"} className="cover-image" /> : (
        <>
          <Headphones aria-hidden="true" />
          {!decorative ? <span>{title.split(" ").slice(0, 2).join(" ")}</span> : null}
        </>
      )}
    </div>
  );
}
