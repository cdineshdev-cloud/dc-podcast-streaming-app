import type { Metadata } from "next";
import { YoutubeTab } from "@/components/public/youtube-tab";
export const metadata: Metadata = { title: "YouTube" };
// Standalone-only document. No Pod HTMLAudio/MediaSession provider is mounted.
export default function YoutubePage() { return <YoutubeTab />; }
