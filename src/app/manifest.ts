import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "DC Podcast Studio",
    short_name: "DC Podcasts",
    description: "Learn cybersecurity, finance and thinking through long-form podcasts.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#090c0a",
    theme_color: "#1ed760",
    categories: ["education", "music", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Search", short_name: "Search", url: "/?view=search", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Downloads", short_name: "Downloads", url: "/?view=downloads", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
