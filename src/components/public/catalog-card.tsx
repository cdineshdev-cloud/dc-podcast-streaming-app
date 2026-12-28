"use client";

import { Play } from "lucide-react";
import { CoverArt } from "@/components/public/cover-art";
import type { PlaylistAvailability } from "@/types/podcast";

export function CatalogCard({ title, description, coverUrl, accent, meta, badge, badgeTone, onOpen }: { title: string; description: string; coverUrl?: string; accent: string; meta: string; badge?: string; badgeTone?: PlaylistAvailability; onOpen: () => void }) {
  return (
    <button className="catalog-card" onClick={onOpen} aria-label={`Open ${title}`}>
      <CoverArt src={coverUrl} accent={accent} title={title} />
      <span className="catalog-card-copy"><strong>{title}</strong><small>{description}</small><em>{meta}</em>{badge ? <span className={`availability-badge is-${badgeTone ?? "online-offline"}`}>{badge}</span> : null}</span>
      <span className="floating-play" aria-hidden="true"><Play /></span>
    </button>
  );
}
