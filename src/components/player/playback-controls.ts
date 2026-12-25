import { formatTime } from "@/lib/format";

/** Mirrors the existing player's non-wrapping queue navigation. */
export function queueNavigation(queue: readonly { id: string }[], currentId?: string) {
  const index = queue.findIndex(episode => episode.id === currentId);
  return { canPrevious: index > 0, canNext: index >= 0 && index + 1 < queue.length };
}

export function hasKnownDuration(duration: number) {
  return Number.isFinite(duration) && duration > 0;
}

function spokenTime(value: number) {
  const seconds = Math.floor(Number.isFinite(value) ? Math.max(0, value) : 0);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds % 3600 / 60);
  const remainder = seconds % 60;
  const parts = [];
  if (hours) parts.push(hours + (hours === 1 ? " hour" : " hours"));
  if (minutes) parts.push(minutes + (minutes === 1 ? " minute" : " minutes"));
  if (remainder || !parts.length) parts.push(remainder + (remainder === 1 ? " second" : " seconds"));
  return parts.join(" ");
}

/** A range's accessible value explains elapsed and remaining in actual units.
 * No live region: progress updates do not create repeated announcements. */
export function playbackPositionText(position: number, duration: number) {
  const elapsed = Number.isFinite(position) ? Math.max(0, position) : 0;
  if (!hasKnownDuration(duration)) return spokenTime(elapsed) + " elapsed, duration unavailable";
  const current = Math.min(elapsed, duration);
  return spokenTime(current) + " elapsed, " + spokenTime(duration - current) + " remaining";
}

export function displayRemainingTime(position: number, duration: number) {
  return hasKnownDuration(duration) ? "-" + formatTime(Math.max(0, duration - position)) : "—";
}
