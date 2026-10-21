/** "Priya Sharma" -> "PS", "priya" -> "P", "" -> "". */
export function initials(name: string, max = 2): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  const picked =
    words.length === 1 ? [words[0] ?? ''] : [words[0] ?? '', words[words.length - 1] ?? ''];
  return picked
    .slice(0, max)
    .map((w) => w.charAt(0).toLocaleUpperCase())
    .join('');
}

/** Stable bucket in [0, buckets) for a string, so an avatar colour never changes between renders. */
export function stableBucket(key: string, buckets: number): number {
  if (buckets <= 0) throw new RangeError('buckets must be positive');
  let hash = 5381;
  for (let i = 0; i < key.length; i += 1) hash = ((hash << 5) + hash + key.charCodeAt(i)) >>> 0;
  return hash % buckets;
}
