// Draws the whole session on one strip: motion curve, hit ticks, detected clips, labelled points.
// Click to jump the labelling video to that moment.

import type { Hit } from '../audio/hit-detector';
import type { MotionSample } from '../motion/motion-energy';
import type { Span } from '../rally/score';

export interface TimelineData {
  duration: number;
  motion: MotionSample[];
  hits: Hit[];
  detected: Span[];
  labels: Span[];
}

const COLORS = {
  bg: '#fffaf2',
  grid: '#eadfcd',
  motion: '#8a7a66',
  hit: '#c2643c',
  detected: 'rgba(79, 122, 74, 0.35)',
  label: '#4f7a4a',
};

export function drawTimeline(canvas: HTMLCanvasElement, data: TimelineData): void {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx || data.duration <= 0) return;
  ctx.scale(dpr, dpr);

  const x = (t: number) => (t / data.duration) * w;
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, w, h);

  // Ten-minute grid.
  ctx.strokeStyle = COLORS.grid;
  for (let t = 600; t < data.duration; t += 600) {
    ctx.beginPath();
    ctx.moveTo(x(t) + 0.5, 0);
    ctx.lineTo(x(t) + 0.5, h);
    ctx.stroke();
  }

  // Detected clips (green bands) and labelled points (bar underneath).
  ctx.fillStyle = COLORS.detected;
  for (const c of data.detected) ctx.fillRect(x(c.start), 0, Math.max(1, x(c.end) - x(c.start)), h - 10);
  ctx.fillStyle = COLORS.label;
  for (const l of data.labels) ctx.fillRect(x(l.start), h - 8, Math.max(1, x(l.end) - x(l.start)), 6);

  // Motion curve.
  const maxMotion = Math.max(1e-6, ...data.motion.map((m) => m.energy));
  ctx.strokeStyle = COLORS.motion;
  ctx.lineWidth = 1;
  ctx.beginPath();
  data.motion.forEach((m, i) => {
    const y = (h - 12) * (1 - m.energy / maxMotion);
    if (i === 0) ctx.moveTo(x(m.time), y);
    else ctx.lineTo(x(m.time), y);
  });
  ctx.stroke();

  // Hit ticks along the top.
  ctx.fillStyle = COLORS.hit;
  for (const hit of data.hits) ctx.fillRect(x(hit.time), 0, 1, 6 + 8 * hit.confidence);
}

export function timeAtClick(canvas: HTMLCanvasElement, e: MouseEvent, duration: number): number {
  const rect = canvas.getBoundingClientRect();
  return ((e.clientX - rect.left) / rect.width) * duration;
}
