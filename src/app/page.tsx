import { PlayerProvider } from "@/components/player/player-provider";
import { PodcastApp } from "@/components/public/podcast-app";
import { PwaProvider } from "@/components/providers/pwa-provider";

export default function Home() {
  return <PwaProvider><PlayerProvider><PodcastApp /></PlayerProvider></PwaProvider>;
}
