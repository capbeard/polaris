export function formatGitHubStars(num?: number): string | null {
  if (typeof num !== 'number' || num <= 0 || !Number.isFinite(num)) return null;
  if (num >= 1000) {
    return `${(num / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  }
  return String(Math.round(num));
}

/** Extract the first Unicode code point (Emoji-safe) uppercased, falling back to '?'. */
export function getAvatarInitial(name?: string, fallback = '?'): string {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (!trimmed) return fallback;
  const first = Array.from(trimmed)[0];
  return first ? first.toUpperCase() : fallback;
}
