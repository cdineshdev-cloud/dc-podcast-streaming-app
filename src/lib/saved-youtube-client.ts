"use client";

import {
  parseYoutubeVideo,
  youtubeThumbnail,
  youtubeVideoId,
  youtubeWatchUrl,
  type YoutubeResult,
} from "@/lib/youtube-link";

const STORAGE_KEY = "pod:local-saved-youtube:v1";

let cached: YoutubeResult[] = [];
let loaded = false;
const listeners = new Set<() => void>();
const EMPTY: YoutubeResult[] = [];

function isValidYoutubeResult(value: unknown): value is YoutubeResult {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<YoutubeResult>;
  return (
    typeof item.id === "string" &&
    item.id.length > 0 &&
    typeof item.title === "string" &&
    typeof item.channel === "string" &&
    typeof item.thumbnail === "string"
  );
}

function load(): void {
  if (typeof window === "undefined") {
    loaded = true;
    return;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      cached = [];
    } else {
      const parsed: unknown = JSON.parse(raw);
      cached = Array.isArray(parsed)
        ? parsed.filter(isValidYoutubeResult).map((item) => ({
            id: youtubeVideoId.test(item.id) ? item.id : item.id,
            title: item.title,
            channel: item.channel,
            thumbnail: youtubeThumbnail(item.thumbnail, item.id) ?? ("https://i.ytimg.com/vi/" + item.id + "/hqdefault.jpg"),
          }))
        : [];
    }
  } catch {
    cached = [];
  }
  loaded = true;
}

function persist(next: YoutubeResult[]): void {
  cached = next;
  loaded = true;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cached));
    } catch {
      // Ignore storage quota or privacy mode errors.
    }
  }
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeLocalSaved(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function getLocalSavedSnapshot(): YoutubeResult[] {
  return loaded ? cached : (load(), cached);
}

export function getEmptySavedSnapshot(): YoutubeResult[] {
  return EMPTY;
}

export function toggleLocalSavedYoutube(video: YoutubeResult): boolean {
  const current = getLocalSavedSnapshot();
  const id = youtubeVideoId.test(video.id) ? video.id : video.id;
  const exists = current.some((item) => item.id === id);
  if (exists) {
    persist(current.filter((item) => item.id !== id));
    return false;
  }
  const normalized: YoutubeResult = {
    id,
    title: video.title?.trim() || "Saved YouTube video",
    channel: video.channel?.trim() || "YouTube",
    thumbnail: youtubeThumbnail(video.thumbnail?.trim(), id) ?? ("https://i.ytimg.com/vi/" + id + "/hqdefault.jpg"),
  };
  persist([normalized, ...current]);
  return true;
}

export function addLocalSavedYoutubeLink(
  urlOrId: string,
  customTitle?: string,
): YoutubeResult | null {
  const id = parseYoutubeVideo(urlOrId);
  if (!id) return null;

  const current = getLocalSavedSnapshot();
  const existing = current.find((item) => item.id === id);
  if (existing) {
    return existing;
  }

  const item: YoutubeResult = {
    id,
    title: customTitle?.trim() || "Saved YouTube video",
    channel: "YouTube",
    thumbnail: "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg",
  };
  persist([item, ...current]);
  return item;
}

function pdfText(value: string): string {
  return value
    .replace(/[^\x20-\x7E]/g, "?")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function wrapLine(text: string, maxChars = 90): string[] {
  const safe = text.replace(/\r?\n/g, " ").trimEnd();
  if (safe.length <= maxChars) return [safe];
  const lines: string[] = [];
  let rest = safe;
  while (rest.length > maxChars) {
    let breakAt = rest.lastIndexOf(" ", maxChars);
    if (breakAt <= 0) breakAt = maxChars;
    lines.push(rest.slice(0, breakAt).trimEnd());
    rest = rest.slice(breakAt).trimStart();
  }
  if (rest.length > 0) lines.push(rest);
  return lines;
}

export function exportSavedYoutubePdf(
  items: YoutubeResult[],
  filename = "saved-youtube-videos.pdf",
): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;

  const lines: Array<{ text: string; size: number; gap: number }> = [
    { text: "Pod - Saved YouTube Videos", size: 16, gap: 24 },
  ];

  items.forEach((item, index) => {
    const heading = `${index + 1}. ${item.title} - ${item.channel}`;
    const wrappedHeading = wrapLine(heading, 82);
    wrappedHeading.forEach((line, lineIdx) => {
      lines.push({
        text: line,
        size: 11,
        gap: lineIdx === wrappedHeading.length - 1 ? 14 : 13,
      });
    });
    const url = `   ${youtubeWatchUrl(item.id)}`;
    lines.push({ text: url, size: 9, gap: 18 });
  });

  const pageWidth = 612;
  const pageHeight = 792;
  const marginX = 48;
  const startY = 744;
  const bottomY = 52;

  const pages: string[][] = [];
  let currentLines: string[] = [];
  let y = startY;

  for (const entry of lines) {
    if (y < bottomY && currentLines.length > 0) {
      pages.push(currentLines);
      currentLines = [];
      y = startY;
    }
    currentLines.push(
      `BT /F1 ${entry.size} Tf 1 0 0 1 ${marginX} ${y} Tm (${pdfText(entry.text)}) Tj ET`,
    );
    y -= entry.gap;
  }
  if (currentLines.length > 0 || pages.length === 0) {
    pages.push(currentLines);
  }

  const objects: string[] = [];
  objects.push("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  const pageObjectIds: number[] = [];
  const fontObjectId = 3 + pages.length * 2;
  pages.forEach((_, idx) => {
    pageObjectIds.push(3 + idx * 2);
  });

  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>\nendobj\n`,
  );

  pages.forEach((contentLines, idx) => {
    const pageId = 3 + idx * 2;
    const contentId = pageId + 1;
    const stream = contentLines.join("\n");
    objects.push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 ${fontObjectId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
    );
    objects.push(
      `${contentId} 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`,
    );
  });

  objects.push(
    `${fontObjectId} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`,
  );

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }

  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }

  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  const blob = new Blob([pdf], { type: "application/pdf" });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
