// Grades detected rally clips against hand-labelled points.
// A label is "found" when detected clips cover at least half of it.
// A detected clip is "junk" when less than half of it overlaps real points.

export interface Span {
  start: number;
  end: number;
}

export interface ClipScore {
  /** Fraction of labelled points found (PRD target ≥ 0.9). */
  recall: number;
  /** Fraction of detected clips that are junk (PRD target ≤ 0.1). */
  junkRate: number;
  missed: Span[];
  junk: Span[];
  /** Kept video as a fraction of the whole session (only when duration is given). */
  keptFraction?: number;
}

function overlap(a: Span, b: Span): number {
  return Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));
}

function covered(target: Span, spans: Span[]): number {
  return spans.reduce((sum, s) => sum + overlap(target, s), 0);
}

export function scoreClips(detected: Span[], labels: Span[], duration?: number): ClipScore {
  const missed = labels.filter((l) => covered(l, detected) < 0.5 * (l.end - l.start));
  const junk = detected.filter((d) => covered(d, labels) < 0.5 * (d.end - d.start));
  const score: ClipScore = {
    recall: labels.length ? (labels.length - missed.length) / labels.length : 1,
    junkRate: detected.length ? junk.length / detected.length : 0,
    missed: missed.map(({ start, end }) => ({ start, end })),
    junk: junk.map(({ start, end }) => ({ start, end })),
  };
  if (duration && duration > 0) {
    score.keptFraction = detected.reduce((s, d) => s + (d.end - d.start), 0) / duration;
  }
  return score;
}
