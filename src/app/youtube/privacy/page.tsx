import type { Metadata } from "next";
import { youtubeConfig } from "@/lib/youtube-data";
import styles from "./privacy.module.css";
export const metadata: Metadata = { title: "YouTube privacy & terms" };
export default function YoutubePrivacyPage() {
  const contact=youtubeConfig()?.contact;
  return <main className={styles.page}>
    <header><a href="/youtube" aria-label="Back to YouTube">← Back to YouTube</a><span>Pod</span></header>
    <article>
      <h1>YouTube privacy &amp; terms</h1>
      <h2>Discovery and search</h2><p>Pod uses YouTube Data API Services to show recent public videos related to study, Indian interviews, habits and other learning interests. Searches send your entered words to the YouTube API. While typing, Pod may request matching videos after a pause, no more than two times per minute. These suggestions are public search results, not YouTube&apos;s private autocomplete.</p>
      <h2>Playback and storage</h2><p>Videos and thumbnails come from YouTube. Pod uses the official embedded player, which receives your browser referrer and may collect playback and device data under Google&apos;s policy. Pod does not collect your YouTube credentials. Recent search results are kept temporarily in memory; up to 30 resume positions are remembered locally in your current tab. YouTube video and audio are not stored in Pod downloads. Pod-owned podcast downloads are separate.</p>
      <h2>Terms and privacy</h2><p>By using this feature you agree to the YouTube Terms of Service. You can read the service terms and privacy policy here:</p>
      <ul><li><a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener">YouTube Terms of Service</a></li><li><a href="https://policies.google.com/privacy" target="_blank" rel="noopener">Google Privacy Policy</a></li>{contact&&<li><a href={"mailto:"+contact}>Privacy contact</a></li>}</ul>
    </article>
  </main>;
}
