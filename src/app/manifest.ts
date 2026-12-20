import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Pod",
    short_name: "Pod",
    description: "Listen to your playlists and save episodes for offline listening.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#090c0a",
    theme_color: "#090c0a",
    categories: ["education", "music", "productivity"],
    icons: [
      { src: "/icons/icon-192.png?v=2", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png?v=2", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png?v=2", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Search", short_name: "Search", url: "/?view=search", icons: [{ src: "/icons/icon-192.png?v=2", sizes: "192x192", type: "image/png" }] },
      { name: "Downloads", short_name: "Downloads", url: "/?view=downloads", icons: [{ src: "/icons/icon-192.png?v=2", sizes: "192x192", type: "image/png" }] },
    ],
  };
}
