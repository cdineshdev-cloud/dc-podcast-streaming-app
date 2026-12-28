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
            thumbnail: youtubeThumbnail(item.thumbnail, item.id) ?? ("https://i.ytimg.com/vi/" + item.id + "/mqdefault.jpg"),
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
    thumbnail: youtubeThumbnail(video.thumbnail?.trim(), id) ?? ("https://i.ytimg.com/vi/" + id + "/mqdefault.jpg"),
  };
  persist([normalized, ...current]);
  return true;
}

export function addLocalSavedYoutubeLink(
  urlOrId: string,
  customTitle?: string,
  customChannel?: string,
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
    channel: customChannel?.trim() || "YouTube",
    thumbnail: "https://i.ytimg.com/vi/" + id + "/mqdefault.jpg",
  };
  persist([item, ...current]);
  return item;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function exportSavedYoutubePdf(
  items: YoutubeResult[],
  filename = "saved-youtube-videos.pdf",
): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;

  const docTitle = escapeHtml(
    filename.replace(/\.pdf$/i, "").trim() || "Pod - Saved YouTube Videos",
  );

  const cardsHtml = items
    .map((item) => {
      const watchUrl = youtubeWatchUrl(item.id) ?? "";
      const thumbUrl =
        youtubeThumbnail(item.thumbnail, item.id) ??
        "https://i.ytimg.com/vi/" + item.id + "/mqdefault.jpg";
      const title = escapeHtml(item.title || "Saved YouTube video");
      const channel = escapeHtml(item.channel || "YouTube");
      const safeWatchUrl = escapeHtml(watchUrl);
      const safeThumbUrl = escapeHtml(thumbUrl);

      return `<article class="card">
        <a class="thumb-link" href="${safeWatchUrl}" target="_blank" rel="noopener noreferrer">
          <img src="${safeThumbUrl}" alt="${title}" referrerpolicy="no-referrer" />
        </a>
        <div class="meta">
          <div class="title">${title}</div>
          <div class="channel">${channel}</div>
          <a class="url" href="${safeWatchUrl}" target="_blank" rel="noopener noreferrer">${safeWatchUrl}</a>
        </div>
      </article>`;
    })
    .join("\n");

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${docTitle}</title>
  <style>
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans Tamil", sans-serif;
      color: #18181b;
      background: #fff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    header {
      margin-bottom: 16px;
      padding-bottom: 10px;
      border-bottom: 1px solid #e4e4e7;
    }
    header h1 {
      margin: 0 0 4px 0;
      font-size: 18px;
      font-weight: 700;
    }
    header p {
      margin: 0;
      font-size: 12px;
      color: #52525b;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 14px;
    }
    .card {
      border: 1px solid #d4d4d8;
      border-radius: 12px;
      overflow: hidden;
      background: #fff;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .thumb-link {
      display: block;
      background: #000;
    }
    .card img {
      aspect-ratio: 16/9;
      object-fit: cover;
      width: 100%;
      display: block;
    }
    .meta {
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .title {
      font-size: 12px;
      font-weight: 700;
      line-height: 1.35;
      color: #18181b;
      word-break: break-word;
    }
    .channel {
      font-size: 11px;
      color: #52525b;
      word-break: break-word;
    }
    .url {
      font-size: 10px;
      color: #2563eb;
      text-decoration: underline;
      word-break: break-all;
      margin-top: 2px;
    }
  </style>
</head>
<body>
  <header>
    <h1>Pod — Saved YouTube Videos</h1>
    <p>${items.length} ${items.length === 1 ? "video" : "videos"}</p>
  </header>
  <main class="grid">
    ${cardsHtml}
  </main>
</body>
</html>`;

  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.opacity = "0";
  iframe.style.pointerEvents = "none";
  document.body.appendChild(iframe);

  const cleanup = () => {
    window.setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    }, 500);
  };

  const triggerPrint = (targetWindow: Window, targetDoc: Document) => {
    let printed = false;
    const doPrint = () => {
      if (printed) return;
      printed = true;
      targetWindow.focus();
      targetWindow.print();
      cleanup();
    };

    const imgs = Array.from(targetDoc.querySelectorAll("img"));
    if (imgs.length === 0) {
      window.setTimeout(doPrint, 100);
      return;
    }

    let remaining = imgs.length;
    const done = () => {
      remaining -= 1;
      if (remaining <= 0) {
        doPrint();
      }
    };

    imgs.forEach((img) => {
      if (img.complete) {
        done();
      } else {
        img.addEventListener("load", done, { once: true });
        img.addEventListener("error", done, { once: true });
      }
    });

    window.setTimeout(doPrint, 3000);
  };

  const frameWindow = iframe.contentWindow;
  const frameDoc = frameWindow?.document;
  if (frameWindow && frameDoc) {
    frameDoc.open();
    frameDoc.write(html);
    frameDoc.close();
    triggerPrint(frameWindow, frameDoc);
    return;
  }

  cleanup();
  const popup = window.open("", "_blank", "noopener,noreferrer");
  if (!popup) return;
  popup.document.open();
  popup.document.write(html);
  popup.document.close();
  triggerPrint(popup, popup.document);
}
