import type { Metadata } from "next";
import { PlayerProvider } from "@/components/player/player-provider";
import { PodcastApp } from "@/components/public/podcast-app";
import { PwaProvider } from "@/components/providers/pwa-provider";
export const metadata: Metadata = { title: "YouTube" };
// Both entry points share the same listener and media ownership.
export default function YoutubePage() { return <PwaProvider><PlayerProvider><PodcastApp initialView="youtube" /></PlayerProvider></PwaProvider>; }
