// The Feasibility Lab (Milestone 0): run each spike on real footage and record the numbers.

import { getDeviceInfo, type DeviceInfo } from './device-info';
import { fmt, mountLabeler, parseLabelFile, type LabelFile } from './labeler';
import { drawTimeline, timeAtClick } from './timeline';
import { scanSession, type MotionMode, type ScanResult } from '../video/session-scan';
import { segmentRallies, type RallyClip } from '../rally/segmenter';
import { scoreClips, type ClipScore, type Span } from '../rally/score';
import { fastCut, type FastCutResult } from '../export/fast-cut';
import type { BallSpeedResult } from '../ml/ball-speed-test';

interface LabState {
  device: DeviceInfo | null;
  file: File | null;
  scan: ScanResult | null;
  clips: RallyClip[];
  labels: Span[];
  score: ClipScore | null;
  exportResult: Omit<FastCutResult, 'blob'> | null;
  ball: BallSpeedResult | null;
}

const TEMPLATE = /* html */ `
<header class="lab-header">
  <h1>CourtSense <span>Lab</span></h1>
  <p>Feasibility tests for Milestone 0. Everything runs on this device — your video never leaves it.</p>
</header>

<section class="card">
  <h2>1 · This device</h2>
  <dl id="device" class="facts"><dt>Checking…</dt></dl>
</section>

<section class="card">
  <h2>2 · Pick a video</h2>
  <input type="file" id="file" accept="video/*,.mov,.mp4,.m4v" />
  <p id="file-info" class="muted"></p>
</section>

<section class="card">
  <h2>3 · Scan the session</h2>
  <div class="row">
    <label>Motion
      <select id="motion-mode">
        <option value="keyframes">Keyframes only (fast)</option>
        <option value="sampled">Every frame, sampled (slower)</option>
      </select>
    </label>
    <label>Samples/sec <input id="sample-fps" type="number" min="1" max="30" value="5" /></label>
    <label><input id="use-audio" type="checkbox" checked /> Sound</label>
    <label><input id="use-video" type="checkbox" checked /> Motion</label>
    <button id="scan" disabled>Scan</button>
    <button id="cancel" class="secondary" hidden>Cancel</button>
  </div>
  <div class="progress"><span>Sound</span><progress id="p-audio" max="1" value="0"></progress></div>
  <div class="progress"><span>Motion</span><progress id="p-video" max="1" value="0"></progress></div>
  <dl id="scan-facts" class="facts"></dl>
</section>

<section class="card">
  <h2>4 · Rallies found</h2>
  <div class="row">
    <label>Gap ends rally (s) <input id="max-gap" type="number" step="0.5" value="2.5" /></label>
    <label>Motion factor <input id="motion-factor" type="number" step="0.5" value="2" /></label>
    <label><input id="merge-faults" type="checkbox" checked /> Merge faults</label>
    <label><input id="use-motion" type="checkbox" checked /> Use motion filter</label>
  </div>
  <canvas id="timeline" class="timeline" title="Click to jump the video"></canvas>
  <p class="legend"><i class="k-hit"></i> sound hits <i class="k-motion"></i> motion <i class="k-det"></i> detected rallies <i class="k-label"></i> your labels</p>
  <dl id="rally-facts" class="facts"></dl>
</section>

<section class="card">
  <h2>5 · Label the real points</h2>
  <p class="muted"><kbd>S</kbd> point starts (serve toss) · <kbd>E</kbd> point ends · <kbd>Space</kbd> play/pause ·
    <kbd>←</kbd>/<kbd>→</kbd> 5 s · <kbd>Shift</kbd>+arrows 30 s · <kbd>1</kbd>/<kbd>2</kbd>/<kbd>4</kbd> speed</p>
  <video id="video" controls playsinline></video>
  <div class="row">
    <button id="save-labels" class="secondary">Save labels</button>
    <label class="button secondary">Load labels <input id="load-labels" type="file" accept="application/json,.json" hidden /></label>
  </div>
  <div id="labeler"></div>
</section>

<section class="card">
  <h2>6 · Export the rallies (no re-encoding)</h2>
  <button id="export" disabled>Export rally video</button>
  <progress id="p-export" max="1" value="0"></progress>
  <dl id="export-facts" class="facts"></dl>
</section>

<section class="card">
  <h2>7 · Ball tracker speed (GPU)</h2>
  <p class="muted">Runs the WASB tennis ball model (5 MB, MIT) 20 times. If a video is picked, it also looks for the ball
    in 3 frames starting where the step 5 player is paused — pause on a rally first.</p>
  <div class="row">
    <label>Run on
      <select id="ball-provider">
        <option value="webgpu">GPU (WebGPU)</option>
        <option value="wasm">CPU (fallback)</option>
      </select>
    </label>
    <label>Model
      <select id="ball-precision">
        <option value="fp16">Half precision (FP16, 2.6 MB)</option>
        <option value="fp32">Full precision (FP32, 5.2 MB)</option>
      </select>
    </label>
    <button id="ball-run">Run ball tracker</button>
  </div>
  <canvas id="ball-canvas" class="ball-canvas" width="512" height="288" hidden></canvas>
  <dl id="ball-facts" class="facts"></dl>
</section>

<section class="card">
  <h2>Results</h2>
  <button id="download-results">Download results JSON</button>
  <p id="error" class="error" role="alert"></p>
</section>
`;

export function mountLab(root: HTMLElement): void {
  root.innerHTML = TEMPLATE;
  const $ = <T extends HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!;

  const state: LabState = { device: null, file: null, scan: null, clips: [], labels: [], score: null, exportResult: null, ball: null };
  const video = $<HTMLVideoElement>('video');
  const labeler = mountLabeler($('labeler'), video);
  const timeline = $<HTMLCanvasElement>('timeline');
  let videoUrl: string | null = null;
  let scanAbort: AbortController | null = null;

  const showError = (err: unknown) => {
    $('error').textContent = err instanceof Error ? err.message : String(err);
    console.error(err);
  };
  const clearError = () => ($('error').textContent = '');

  // 1 · Device
  void getDeviceInfo().then((d) => {
    state.device = d;
    setFacts($('device'), {
      Browser: d.userAgent,
      'GPU (WebGPU)': d.gpuAdapter ?? 'not available',
      'Video decoding (WebCodecs)': yesNo(d.webcodecsVideo),
      'Audio decoding (WebCodecs)': yesNo(d.webcodecsAudio),
      'Save to disk directly': yesNo(d.saveFilePicker),
      'Private file storage': yesNo(d.privateFileStorage),
      'CPU cores': d.cores ?? '?',
    });
  });

  // 2 · File
  $<HTMLInputElement>('file').addEventListener('change', (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    state.file = file;
    state.scan = null;
    state.clips = [];
    $('file-info').textContent = `${file.name} · ${(file.size / 1e9).toFixed(2)} GB`;
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    videoUrl = URL.createObjectURL(file);
    video.src = videoUrl;
    $<HTMLButtonElement>('scan').disabled = false;
    $<HTMLButtonElement>('export').disabled = true;
    refresh();
  });

  // 3 · Scan
  $('scan').addEventListener('click', async () => {
    if (!state.file) return;
    clearError();
    scanAbort = new AbortController();
    toggleScanning(true);
    $<HTMLProgressElement>('p-audio').value = 0;
    $<HTMLProgressElement>('p-video').value = 0;
    try {
      state.scan = await scanSession(
        state.file,
        {
          motionMode: $<HTMLSelectElement>('motion-mode').value as MotionMode,
          sampleFps: Number($<HTMLInputElement>('sample-fps').value) || 5,
          audio: $<HTMLInputElement>('use-audio').checked,
          video: $<HTMLInputElement>('use-video').checked,
        },
        (p) => ($<HTMLProgressElement>(p.kind === 'audio' ? 'p-audio' : 'p-video').value = p.fraction),
        scanAbort.signal,
      );
      $<HTMLProgressElement>('p-audio').value = 1;
      $<HTMLProgressElement>('p-video').value = 1;
      const s = state.scan;
      setFacts($('scan-facts'), {
        'Video length': fmt(s.duration),
        'Scan time': `${(s.timings.totalMs / 1000).toFixed(1)} s`,
        'Speed': `${s.timings.speedFactor.toFixed(0)}× real time`,
        'Projected for 2 h': `${((7200 / s.timings.speedFactor) / 60).toFixed(1)} min (gate: ≤ 10 min on Mac)`,
        'Sound time': s.timings.audioMs === null ? '—' : `${(s.timings.audioMs / 1000).toFixed(1)} s`,
        'Motion time': s.timings.videoMs === null ? '—' : `${(s.timings.videoMs / 1000).toFixed(1)} s`,
        'Hits heard': s.hits.length,
        'Frames analysed': s.framesAnalysed,
        'Tracks': `${s.tracks.videoCodec ?? '—'} ${s.tracks.width}×${s.tracks.height} · ${s.tracks.audioCodec ?? 'no audio'} ${s.tracks.audioSampleRate ?? ''}`,
      });
      $<HTMLButtonElement>('export').disabled = false;
      refresh();
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) showError(err);
    } finally {
      toggleScanning(false);
    }
  });
  $('cancel').addEventListener('click', () => scanAbort?.abort());

  function toggleScanning(on: boolean) {
    $<HTMLButtonElement>('scan').disabled = on;
    $('cancel').hidden = !on;
  }

  // 4 · Rally finder (recomputes instantly when settings change)
  for (const id of ['max-gap', 'motion-factor', 'merge-faults', 'use-motion']) $(id).addEventListener('input', refresh);
  timeline.addEventListener('click', (e) => {
    const d = state.scan?.duration ?? video.duration;
    if (d) labeler.seek(timeAtClick(timeline, e, d));
  });
  window.addEventListener('resize', () => draw());

  function refresh() {
    const s = state.scan;
    if (s) {
      state.clips = segmentRallies(s.hits, {
        duration: s.duration,
        maxGapSeconds: Number($<HTMLInputElement>('max-gap').value) || 2.5,
        motionFactor: Number($<HTMLInputElement>('motion-factor').value) || 2,
        mergeFaults: $<HTMLInputElement>('merge-faults').checked,
        motion: $<HTMLInputElement>('use-motion').checked ? s.motion : undefined,
      });
      state.score = state.labels.length ? scoreClips(state.clips, state.labels, s.duration) : null;
      const kept = state.clips.reduce((t, c) => t + (c.end - c.start), 0);
      setFacts($('rally-facts'), {
        'Rallies found': state.clips.length,
        'Video kept': `${fmt(kept)} of ${fmt(s.duration)} (${((kept / s.duration) * 100).toFixed(0)}%)`,
        'Faults merged': state.clips.filter((c) => c.faultMerged).length,
        ...(state.score
          ? {
              'Points found (recall)': `${pct(state.score.recall)} — gate ≥ 80%, target 90%`,
              'Junk clips': `${pct(state.score.junkRate)} — gate ≤ 20%, target 10%`,
              'Missed points': state.score.missed.map((m) => fmt(m.start)).join(', ') || 'none',
            }
          : { Scoring: 'Label some points (step 5) to score detection.' }),
      });
    }
    draw();
  }

  function draw() {
    const duration = state.scan?.duration ?? (Number.isFinite(video.duration) ? video.duration : 0);
    drawTimeline(timeline, {
      duration,
      motion: state.scan?.motion ?? [],
      hits: state.scan?.hits ?? [],
      detected: state.clips,
      labels: state.labels,
    });
  }

  // 5 · Labels
  labeler.onChange((points) => {
    state.labels = points;
    refresh();
  });
  video.addEventListener('loadedmetadata', draw);
  $('save-labels').addEventListener('click', () => {
    const data: LabelFile = { video: state.file?.name ?? '', duration: video.duration || 0, points: labeler.getPoints() };
    download(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), 'session-01.json');
  });
  $<HTMLInputElement>('load-labels').addEventListener('change', async (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try {
      labeler.setPoints(parseLabelFile(await f.text()).points);
    } catch (err) {
      showError(err);
    }
  });

  // 6 · Export
  $('export').addEventListener('click', async () => {
    if (!state.file || state.clips.length === 0) return showError('No rallies to export yet — scan first.');
    clearError();
    const button = $<HTMLButtonElement>('export');
    button.disabled = true;
    const name = state.file.name.replace(/\.[^.]+$/, '') + '-rallies.mp4';
    try {
      const writable = await pickWritable(name);
      const result = await fastCut(state.file, state.clips, writable ?? undefined, (f) => ($<HTMLProgressElement>('p-export').value = f));
      if (writable) await writable.close().catch(() => undefined);
      if (result.blob) download(result.blob, name);
      const { blob: _blob, ...stats } = result;
      state.exportResult = stats;
      const snaps = result.snapSeconds.flatMap((s) => [s.before, s.after]);
      setFacts($('export-facts'), {
        'Export time': `${(result.elapsedMs / 1000).toFixed(1)} s (gate: < 2 min on Mac)`,
        'Clips written': result.segments,
        'Output length': fmt(result.outputSeconds),
        'Keyframe snap (avg / max)': snaps.length
          ? `${(snaps.reduce((a, b) => a + b, 0) / snaps.length).toFixed(2)} s / ${Math.max(...snaps).toFixed(2)} s`
          : '—',
        'Saved as': writable ? 'file you chose' : 'download',
      });
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) showError(err);
    } finally {
      button.disabled = false;
    }
  });

  // 7 · Ball tracker speed
  $('ball-run').addEventListener('click', async () => {
    clearError();
    const button = $<HTMLButtonElement>('ball-run');
    button.disabled = true;
    $('ball-facts').replaceChildren();
    try {
      const { runBallSpeedTest, grabFrames } = await import('../ml/ball-speed-test');
      const provider = $<HTMLSelectElement>('ball-provider').value as 'webgpu' | 'wasm';
      const frames = state.file ? await grabFrames(state.file, video.currentTime || 0) : undefined;
      const precision = $<HTMLSelectElement>('ball-precision').value as 'fp16' | 'fp32';
      const r = await runBallSpeedTest(provider, 20, frames, precision);
      state.ball = r;
      setFacts($('ball-facts'), {
        'Ran on': `${r.provider === 'webgpu' ? 'GPU (WebGPU)' : 'CPU (WebAssembly)'} · ${r.precision.toUpperCase()} model`,
        'Model load': `${r.loadMs.toFixed(0)} ms`,
        'First run (warm-up)': `${r.firstRunMs.toFixed(0)} ms`,
        'Per run (avg / p95)': `${r.avgMs.toFixed(1)} ms / ${r.p95Ms.toFixed(1)} ms`,
        'Frames tracked per second': `${r.framesPerSecond.toFixed(0)} (gate: ≥ 25 on Mac, ≥ 5 on iPhone)`,
        ...(r.gpuVsCpuMaxDiff !== undefined
          ? {
              'GPU agrees with CPU': r.gpuVsCpuMaxDiff < 0.02
                ? `yes (max difference ${r.gpuVsCpuMaxDiff.toExponential(1)})`
                : `NO — max difference ${r.gpuVsCpuMaxDiff.toFixed(3)}; GPU results are wrong on this browser`,
            }
          : {}),
        'Projected for a 2 h session at 30 fps': `${((7200 * 30) / r.framesPerSecond / 60).toFixed(0)} min (every frame)`,
        ...(r.peaks
          ? {
              'Ball in frames (≥ 50% = found)': r.peaks
                .map((p, i) => (p ? `#${i + 1} ${p.score >= 0.5 ? 'found' : 'weak'} at (${p.x}, ${p.y}) ${(p.score * 100).toFixed(0)}%` : `#${i + 1} —`))
                .join(' · '),
            }
          : { 'Ball check': 'Pick a video to also test on real frames.' }),
      });
      const canvas = $<HTMLCanvasElement>('ball-canvas');
      if (frames) {
        canvas.hidden = false;
        const ctx = canvas.getContext('2d')!;
        ctx.putImageData(new ImageData(new Uint8ClampedArray(frames[1]!), 512, 288), 0, 0);
        const p = r.peaks?.[1];
        if (p && p.score >= 0.5) {
          ctx.strokeStyle = '#ffd23f';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 10, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else canvas.hidden = true;
    } catch (err) {
      showError(err);
    } finally {
      button.disabled = false;
    }
  });

  // Results
  $('download-results').addEventListener('click', () => {
    const s = state.scan;
    const results = {
      device: state.device,
      file: state.file ? { name: state.file.name, bytes: state.file.size } : null,
      scan: s ? { duration: s.duration, timings: s.timings, tracks: s.tracks, hits: s.hits.length, framesAnalysed: s.framesAnalysed } : null,
      rallies: { count: state.clips.length, clips: state.clips },
      labels: state.labels.length,
      score: state.score,
      export: state.exportResult,
      ballTracker: state.ball,
    };
    download(new Blob([JSON.stringify(results, null, 2)], { type: 'application/json' }), `lab-results-${Date.now()}.json`);
  });
}

type SaveFilePicker = (opts: { suggestedName: string; types?: { description: string; accept: Record<string, string[]> }[] }) => Promise<{
  createWritable(): Promise<WritableStream & { close(): Promise<void> }>;
}>;

async function pickWritable(name: string) {
  const picker = (window as Window & { showSaveFilePicker?: SaveFilePicker }).showSaveFilePicker;
  if (!picker) return null; // Safari/iPhone: build in memory, then download.
  const handle = await picker({ suggestedName: name, types: [{ description: 'MP4 video', accept: { 'video/mp4': ['.mp4'] } }] });
  return handle.createWritable();
}

function setFacts(dl: HTMLElement, facts: Record<string, string | number>) {
  dl.replaceChildren(
    ...Object.entries(facts).flatMap(([k, v]) => {
      const dt = document.createElement('dt');
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.textContent = String(v);
      return [dt, dd];
    }),
  );
}

function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

const yesNo = (b: boolean) => (b ? 'yes' : 'no');
const pct = (n: number) => `${(n * 100).toFixed(0)}%`;
