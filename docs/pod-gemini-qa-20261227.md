# Pod independent UI/UX audit and combined release

The independent Gemini Neon public-app audit (six emulated viewports, public pages only) is available at https://gemini.google.com/app/2320c06096765e9b. It identified useful issues in the live PR22 build. Its reported observations are not equivalent to physical-device testing or our own CI results.

This candidate combines PR #23 (visible mini video player, Show more, safe text decoding), PR #24 (owner-authorized Unlisted uploads) and the following follow-up work. It retains Pod's existing theme choices, legacy B2/Cloudinary audio, ordinary downloads, public/private route guard and official video-player controls.

| Reported behavior | Implementation |
| --- | --- |
| Browser/Android Back leaves app from playlist or Now Playing | Standalone history stores root/view and modal layer; Back restores the prior screen, minimizes visible long-video player, or exits a short. Embedded host stays isolated. |
| Modal focus/background | Native modal dialog presentation and explicit modal semantics retained; actual native :modal assertion added. Docked video deliberately remains nonmodal. |
| Literal HTML entities | PR23 bounded display-text decoding retained; no HTML rendering. |
| Duplicate title and raw Markdown on episodes | Plain-text display normalization, title deduplication, stored descriptions unchanged. |
| Shorts constrained scroll/extra transport | Two-column discovery previews, edge-to-edge portrait mode and native controls only, vertical snap next/previous; actual swipe surface or keyboard controls. Provider short-duration search is not a guaranteed Shorts-only source. |
| Double-tap on video cards | Explicit card and suggestion taps attempt playback only after the official frame is visible and ready; browser autoplay policies may still require an explicit tap. Reopening a dock keeps its actual iframe. |
| Video context/duration | Channel/date, long duration as H:MM:SS, unobtrusive optional Up next. |
| Enter search | Enter triggers current query safely, including composition guard; results show the query. |
| Root tab highlight in playlist | Active root preserved in history. |
| Theme swatches, duplicates | Correct listener light/dark swatches; single visible public theme picker. Preview remains open by design to allow comparing palettes; no changes to saved theme semantics. |
| PWA splash and shortcut | Manifest uses default browser theme color; includes YouTube shortcut. |
| Topic rail | Thin desktop/tablet scrollbar for discovery topics; no forced horizontal clipping of individual buttons. |
| Privacy discoverability | Existing dedicated reading page, /privacy compatibility redirect, subtle desktop footer link. |
| Audio player labels/context | Accurate 10-second skip labels, concise Sleep control, playlist title in supported MediaSession playback flows; artwork aspect preserved for teaching diagrams. |
| Search spacing/scope and suggestions | Pod-only search copy, focus spacing, dropdown width and thumbnail suggestions when provider metadata exists. |
| API error removes tab | Initial unknown/transient errors keep the tab and retry state; explicitly reported Admin OFF hides it and prevents playback. |

## Upload proof
Actual local Chromium encoded 2.000-second and 960.000-second synthetic WAV files using the unchanged browser WebAssembly converter. Long result: 1280×720, H.264 (avc1), AAC (mp4a), 4,890,102 bytes, zero page errors. Source SHA-256 5a468d1eeff8014b428fea9bf5856c461ec743acef75b98bac983906d7308e58. File sizes and conversion time depend on real media/device. The long test uses silence and generated default artwork; no real channel upload, provider media download, or personal data.

## Remaining physical/owner acceptance
Real mobile device native keyboard/gesture behavior, embedded provider settings and platform fullscreen/PiP availability, mobile memory limits on long encoding, and one real owner-authorized upload plus playback. YouTube ads, copyright checks, access restrictions, quotas and network limitations cannot be eliminated by Pod. No universal zero-bug claim is made.
