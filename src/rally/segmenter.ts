// Turns detected hit sounds (and optional on-court motion) into rally clips:
// serve to end of rally, padded, with a fault merged into the point that follows.

import type { Hit } from '../audio/hit-detector';
import type { MotionSample } from '../motion/motion-energy';

export interface RallyClip {
  /** Clip start in seconds (padded before the first hit). */
  start: number;
  /** Clip end in seconds (padded after the last hit). */
  end: number;
  firstHit: number;
  lastHit: number;
  hitCount: number;
  /** True when a fault was folded into this point. */
  faultMerged: boolean;
  /** Mean on-court motion between first and last hit (if motion was supplied). */
  motion?: number;
}

export interface SegmenterOptions {
  /** Video length in seconds, used to clamp padding. */
  duration: number;
  /** A gap longer than this ends a rally. */
  maxGapSeconds?: number;
  /** Clips with fewer hits are dropped (after fault merging). */
  minHits?: number;
  preRollSeconds?: number;
  postRollSeconds?: number;
  /** Merge a short run (a fault) into a run starting within this many seconds. */
  mergeFaults?: boolean;
  faultMaxHits?: number;
  faultMergeSeconds?: number;
  /** Motion samples for the whole video; enables the motion filter. */
  motion?: MotionSample[];
  /** Keep a clip only if its motion is at least this multiple of the session median. */
  motionFactor?: number;
}

const DEFAULTS = {
  maxGapSeconds: 2.5,
  minHits: 2,
  preRollSeconds: 1.5,
  postRollSeconds: 1.0,
  mergeFaults: true,
  faultMaxHits: 2,
  faultMergeSeconds: 10,
  motionFactor: 2,
};

interface Run {
  hits: number[];
  faultMerged: boolean;
}

export function segmentRallies(hits: Hit[], options: SegmenterOptions): RallyClip[] {
  const o = { ...DEFAULTS, ...options };
  const times = hits.map((h) => h.time).sort((a, b) => a - b);
  if (times.length === 0) return [];

  // 1. Group hits into runs separated by long gaps.
  let runs: Run[] = [];
  for (const t of times) {
    const last = runs[runs.length - 1];
    if (last && t - last.hits[last.hits.length - 1]! <= o.maxGapSeconds) last.hits.push(t);
    else runs.push({ hits: [t], faultMerged: false });
  }

  // 2. Fold a fault (short run) into the point that starts soon after it.
  if (o.mergeFaults) {
    const merged: Run[] = [];
    for (let i = 0; i < runs.length; i++) {
      const run = runs[i]!;
      const next = runs[i + 1];
      if (
        next &&
        run.hits.length <= o.faultMaxHits &&
        next.hits[0]! - run.hits[run.hits.length - 1]! <= o.faultMergeSeconds
      ) {
        next.hits = [...run.hits, ...next.hits];
        next.faultMerged = true;
        continue;
      }
      merged.push(run);
    }
    runs = merged;
  }

  // 3. Drop runs that are too short to be a point.
  runs = runs.filter((r) => r.hits.length >= o.minHits);

  // 4. Motion filter: a real point has players moving on our court.
  const motion = o.motion && o.motion.length > 0 ? o.motion : null;
  const medianMotion = motion ? median(motion.map((m) => m.energy)) : 0;

  const clips: RallyClip[] = [];
  for (const run of runs) {
    const firstHit = run.hits[0]!;
    const lastHit = run.hits[run.hits.length - 1]!;
    const clip: RallyClip = {
      start: Math.max(0, firstHit - o.preRollSeconds),
      end: Math.min(o.duration, lastHit + o.postRollSeconds),
      firstHit,
      lastHit,
      hitCount: run.hits.length,
      faultMerged: run.faultMerged,
    };
    if (motion) {
      clip.motion = meanMotion(motion, firstHit, lastHit);
      if (clip.motion < medianMotion * o.motionFactor) continue;
    }
    clips.push(clip);
  }
  return clips;
}

function meanMotion(motion: MotionSample[], from: number, to: number): number {
  let sum = 0;
  let n = 0;
  for (const m of motion) {
    if (m.time >= from && m.time <= to) {
      sum += m.energy;
      n++;
    }
  }
  return n ? sum / n : 0;
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}
