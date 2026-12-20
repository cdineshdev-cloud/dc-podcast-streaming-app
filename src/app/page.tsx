import { PlayerProvider } from "@/components/player/player-provider";
import { PodcastApp } from "@/components/public/podcast-app";
import { PwaProvider } from "@/components/providers/pwa-provider";
import { ThemeProvider } from "@/components/providers/theme-provider";

export default function Home() {
  return <ThemeProvider><PwaProvider><PlayerProvider><PodcastApp /></PlayerProvider></PwaProvider></ThemeProvider>;
}
