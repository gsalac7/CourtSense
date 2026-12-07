export interface TimeSpan {
  start: number;
  end: number;
}

/** Sort spans and merge any that overlap or sit within `tolerance` seconds of each other. */
export function mergeSpans(spans: TimeSpan[], tolerance = 0): TimeSpan[] {
  const sorted = spans.filter((s) => s.end > s.start).sort((a, b) => a.start - b.start);
  const out: TimeSpan[] = [];
  for (const s of sorted) {
    const last = out[out.length - 1];
    if (last && s.start <= last.end + tolerance) last.end = Math.max(last.end, s.end);
    else out.push({ start: s.start, end: s.end });
  }
  return out;
}
