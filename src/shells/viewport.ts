export function battlefieldViewport(ratio: number): { width: number; height: number } {
  if (ratio >= 1) return { width: Math.max(1200, Math.min(1680, 920 * ratio)), height: 920 };
  return { width: 748, height: Math.max(920, 748 / ratio) };
}
