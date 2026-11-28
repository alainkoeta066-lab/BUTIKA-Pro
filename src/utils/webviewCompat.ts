export function parseChromeMajor(ua: string): number | null {
  if (typeof ua !== 'string' || ua.length === 0) {
    return null;
  }
  const match = /Chrome\/(\d+)/.exec(ua);
  if (!match) {
    return null;
  }
  const parsed = Number(match[1]);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return null;
  }
  return parsed;
}
