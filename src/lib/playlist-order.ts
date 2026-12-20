export function sortPlaylistItems<T extends { id: string; order: number }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

export function movePlaylistItem<T extends { id: string; order: number }>(items: readonly T[], id: string, direction: "up" | "down"): Array<{ id: string; order: number }> {
  const sorted = sortPlaylistItems(items);
  const index = sorted.findIndex((item) => item.id === id);
  const next = index + (direction === "up" ? -1 : 1);
  if (index < 0 || next < 0 || next >= sorted.length) return [];
  [sorted[index], sorted[next]] = [sorted[next], sorted[index]];
  return sorted.flatMap((item, i) => item.order === i + 1 ? [] : [{ id: item.id, order: i + 1 }]);
}
