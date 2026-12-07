// Labelling helper: mark where each real point starts (serve toss) and ends,
// while watching the session. Produces the ground truth that rally detection is scored on.
//
// Keys: S = point starts here · E = point ends here · Space = play/pause
//       ← / → = back/forward 5 s · Shift+← / → = 30 s · 1/2/4 = playback speed

import type { Span } from '../rally/score';

export interface LabelFile {
  video: string;
  duration: number;
  points: Span[];
}

export interface Labeler {
  getPoints(): Span[];
  setPoints(points: Span[]): void;
  seek(time: number): void;
  onChange(cb: (points: Span[]) => void): void;
}

export function mountLabeler(root: HTMLElement, video: HTMLVideoElement): Labeler {
  let points: Span[] = [];
  let pendingStart: number | null = null;
  const listeners: ((p: Span[]) => void)[] = [];

  const status = el('p', 'labeler-status');
  const list = el('ol', 'labeler-list');
  root.append(status, list);

  const changed = () => {
    points.sort((a, b) => a.start - b.start);
    render();
    listeners.forEach((cb) => cb(points.slice()));
  };

  function render() {
    status.textContent =
      pendingStart === null
        ? `${points.length} points marked. Press S at a serve toss.`
        : `Point started at ${fmt(pendingStart)} — press E when it ends.`;
    list.replaceChildren(
      ...points.map((p, i) => {
        const li = el('li');
        const jump = el('button', 'link');
        jump.textContent = `${fmt(p.start)} → ${fmt(p.end)} (${(p.end - p.start).toFixed(1)} s)`;
        jump.onclick = () => (video.currentTime = p.start);
        const del = el('button', 'link danger');
        del.textContent = 'remove';
        del.onclick = () => {
          points.splice(i, 1);
          changed();
        };
        li.append(jump, ' ', del);
        return li;
      }),
    );
  }

  const onKey = (e: KeyboardEvent) => {
    if (!root.isConnected || (e.target as HTMLElement).closest('input, textarea, select')) return;
    const step = e.shiftKey ? 30 : 5;
    switch (e.key.toLowerCase()) {
      case 's':
        pendingStart = video.currentTime;
        render();
        break;
      case 'e':
        if (pendingStart !== null && video.currentTime > pendingStart) {
          points.push({ start: pendingStart, end: video.currentTime });
          pendingStart = null;
          changed();
        }
        break;
      case ' ':
        e.preventDefault();
        if (video.paused) void video.play();
        else video.pause();
        break;
      case 'arrowleft':
        video.currentTime = Math.max(0, video.currentTime - step);
        break;
      case 'arrowright':
        video.currentTime = Math.min(video.duration || Infinity, video.currentTime + step);
        break;
      case '1':
      case '2':
      case '4':
        video.playbackRate = Number(e.key);
        break;
      default:
        return;
    }
  };
  document.addEventListener('keydown', onKey);
  render();

  return {
    getPoints: () => points.slice(),
    setPoints(p) {
      points = p.map(({ start, end }) => ({ start, end }));
      pendingStart = null;
      changed();
    },
    seek(t) {
      video.currentTime = t;
    },
    onChange(cb) {
      listeners.push(cb);
    },
  };
}

export function parseLabelFile(text: string): LabelFile {
  const data = JSON.parse(text) as Partial<LabelFile>;
  if (!Array.isArray(data.points)) throw new Error('Label file has no "points" list.');
  for (const p of data.points) {
    if (typeof p?.start !== 'number' || typeof p?.end !== 'number' || p.end <= p.start) {
      throw new Error('Every point needs a numeric start and a later end.');
    }
  }
  return { video: data.video ?? '', duration: data.duration ?? 0, points: data.points };
}

export function fmt(seconds: number): string {
  const s = Math.max(0, seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = (s % 60).toFixed(1).padStart(4, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}
