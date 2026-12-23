/** Compares dotted numeric versions (e.g. 0.2.0). Non-numeric parts compare as 0. */
export function isOlderVersion(current: string, latest: string): boolean {
  const a = current.split(/[.+-]/).slice(0, 3).map((n) => Number.parseInt(n, 10) || 0);
  const b = latest.split('.').map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? 0) < (b[i] ?? 0)) return true;
    if ((a[i] ?? 0) > (b[i] ?? 0)) return false;
  }
  return false;
}
