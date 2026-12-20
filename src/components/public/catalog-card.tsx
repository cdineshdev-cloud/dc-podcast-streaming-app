"use client";

import { Play } from "lucide-react";
import { CoverArt } from "@/components/public/cover-art";

export function CatalogCard({ title, description, coverUrl, accent, meta, onOpen }: { title: string; description: string; coverUrl?: string; accent: string; meta: string; onOpen: () => void }) {
  return (
    <button className="catalog-card" onClick={onOpen} aria-label={`Open ${title}`}>
      <CoverArt src={coverUrl} accent={accent} title={title} />
      <span className="catalog-card-copy"><strong>{title}</strong><small>{description}</small><em>{meta}</em></span>
      <span className="floating-play" aria-hidden="true"><Play /></span>
    </button>
  );
}
