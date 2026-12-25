import type { Metadata } from "next";
import { PlayerProvider } from "@/components/player/player-provider";
import { PodcastApp } from "@/components/public/podcast-app";
import { PwaProvider } from "@/components/providers/pwa-provider";
import { StudyDesktopPodBridge } from "@/components/public/study-desktop-pod-bridge";

export const metadata: Metadata = { title: "Pod · Listener", robots: { index: false, follow: false } };

export default function StudyDesktopEmbed() {
  return <PwaProvider embedded><PlayerProvider embedded><PodcastApp embedded /><StudyDesktopPodBridge /></PlayerProvider></PwaProvider>;
}
