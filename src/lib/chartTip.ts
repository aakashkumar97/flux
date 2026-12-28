/**
 * Tooltip alignment for bar `idx` of `count` (or a position in px of a width): near an edge the tip
 * anchors inward so it is not clipped. 0.3 keeps a centred tip whole on a 320 px phone.
 */
export function tipAlign(idx: number, count: number): 'start' | 'center' | 'end' {
  if (count <= 2) return idx === 0 ? 'start' : 'end';
  if (idx < count * 0.3) return 'start';
  if (idx >= count * 0.7) return 'end';
  return 'center';
}

/** One column of components/RateBars.svelte; every text is ready to show. */
export interface RateBar {
  /** Short text under the column. */
  label: string;
  /** Tooltip heading. */
  tip: string;
  down: string;
  up: string;
  /** Bold number under the column. */
  value: string;
  downPct: number;
  upPct: number;
}

/** More columns than this are drawn slim, without numbers under them. */
export const DENSE_BARS = 14;
const DENSE_LABEL_EVERY = 5;

/** Which columns carry their label: all of a short chart, every fifth of a long one, always the newest. */
export function showBarLabel(idx: number, count: number): boolean {
  return count <= DENSE_BARS || (count - 1 - idx) % DENSE_LABEL_EVERY === 0;
}
