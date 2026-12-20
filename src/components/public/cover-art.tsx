import Image from "next/image";
import { Headphones } from "lucide-react";

export function CoverArt({ src, accent, title, size = "card" }: { src?: string; accent?: string; title: string; size?: "card" | "hero" | "mini" }) {
  return (
    <div className={`cover-art cover-${size}`} style={{ background: accent ?? "linear-gradient(135deg,#22c55e,#052e16)" }} aria-label={`${title} cover art`}>
      {src ? <Image src={src} alt="" fill sizes={size === "mini" ? "56px" : size === "hero" ? "240px" : "220px"} className="cover-image" /> : (
        <>
          <Headphones aria-hidden="true" />
          <span>{title.split(" ").slice(0, 2).join(" ")}</span>
        </>
      )}
    </div>
  );
}
