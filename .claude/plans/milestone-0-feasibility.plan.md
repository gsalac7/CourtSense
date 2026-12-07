# Plan: Milestone 0 — Feasibility Check (browser go/no-go)

**Source PRD**: `.claude/prds/courtsense.prd.md`
**Selected Milestone**: 0 — Feasibility check
**Complexity**: Medium (~4–5 focused days)

## Summary
Build a throwaway-but-tidy "Lab" page that runs the riskiest pieces of CourtSense on the owner's real footage, on Mac and iPhone, and records hard numbers: long-file reading speed, rally detection by sound + motion against hand-labelled truth, fast no-re-encode cutting, and ML inference speed (ball tracker + pose). The output is a short results report and a recorded browser-vs-native decision. Pure logic (hit detection, motion scoring, rally segmentation, scoring) is built test-first so it carries straight into Milestone 1.

## Patterns to Mirror
No existing code — `CourtSense/` contains only the PRD. Conventions are established here and recorded in the scaffold rather than copied:

| Category | Source | Pattern |
|---|---|---|
| Naming | — (none exists) | Establish: kebab-case files, `camelCase` functions, `PascalCase` types; one module per concern under `src/` |
| Errors | — (none exists) | Establish: pure functions return results or throw typed errors; Lab UI shows every failure on screen (no silent fallbacks — capability checks for WebGPU/WebCodecs reported explicitly) |
| Logging | — (none exists) | Establish: each spike emits a structured result object (device, browser, timings, metrics) shown in the Lab and downloadable as JSON |
| Data access | — (none exists) | Establish: video read from user-picked `File` streamed in chunks; never loaded whole; no network calls except static model files |
| Tests | — (none exists) | Establish: Vitest, `*.test.ts` next to source, synthetic signals as fixtures (no real video in tests) |

## Files to Change
| File | Action | Why |
|---|---|---|
| `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `.gitignore` | CREATE | Vite + strict TypeScript + Vitest scaffold; `base` set for GitHub Pages; ignore videos and model weights |
| `index.html`, `src/main.ts`, `src/lab/lab-page.ts` | CREATE | Lab page: pick file, run spikes, show and download results |
| `src/lab/device-info.ts` | CREATE | Capture browser, device, WebGPU / WebCodecs / Web Audio capability flags |
| `src/video/frame-reader.ts`, `src/video/frame-reader.worker.ts` | CREATE | Spike A — stream-decode a long file in a worker, sampled low-res frames |
| `src/audio/hit-detector.ts` (+ `.test.ts`) | CREATE | Spike B — find racket/bounce "pock" sounds from the audio track |
| `src/motion/motion-energy.ts` (+ `.test.ts`) | CREATE | Spike C — on-court motion score from low-res frame differences |
| `src/rally/segmenter.ts` (+ `.test.ts`) | CREATE | Spike D — fuse hits + motion into rally clips with padding and fault merging |
| `src/rally/score.ts` (+ `.test.ts`) | CREATE | Compare detected clips vs. labels → recall, junk-clip rate |
| `src/export/fast-cut.ts` | CREATE | Spike E — export rally clips without re-encoding |
| `src/ml/ball-speed-test.ts`, `src/ml/pose-speed-test.ts` | CREATE | Spike F — time ball-tracker and pose inference on GPU |
| `tools/export_wasb_onnx.py`, `tools/README.md` | CREATE | Convert the WASB tennis ball-tracking weights to ONNX (FP16) for the browser |
| `fixtures/labels/session-01.json` | CREATE | Owner's hand-labelled rally start/end times for one real session |
| `docs/feasibility.md` | CREATE | Results report: numbers per device, pass/fail per gate |
| `docs/adr/0001-browser-vs-native.md`, `docs/adr/README.md` | CREATE | Recorded decision (architecture-decision-records skill) |
| `.claude/prds/courtsense.prd.md` | UPDATE | Milestone 0 status → complete after results; resolve open questions answered along the way |

## Tasks

### Task 1: Scaffold and deploy target
- **Action**: Create the Vite + TypeScript (strict) + Vitest project and a bare Lab page. Prepare GitHub Pages deployment so the Lab opens on the iPhone without localhost. Creating the GitHub repo and publishing Pages are outward-facing — **ask the owner before doing either**.
- **Mirror**: `vite-patterns`, `typescript-patterns` skills.
- **Validate**: `npm run typecheck && npm test && npm run build`; Lab page loads on Mac and on iPhone via the Pages URL and shows the capability flags.

### Task 2: Ground truth from real footage (owner + Claude)
- **Action**: Owner supplies one real ~2-hour session (kept local, never committed) and ideally one short 60fps rally clip. Owner marks each real point's start (serve toss) and end; Claude builds a small labelling helper in the Lab (press a key at start/end while scrubbing) that saves `fixtures/labels/session-01.json`. Use the `ffmpeg` skill to cut 3–5 short test clips (rally, warm-up, changeover) for quick iteration.
- **Mirror**: Data-access pattern above (stream from `File`).
- **Validate**: Labels JSON loads and lists every point; spot-check 5 points by jumping to them.

### Task 3: Spike A — read a 2-hour file fast
- **Action**: In a Web Worker, demux and hardware-decode the file in chunks, sampling ~5 frames/sec downscaled to ~160×90, plus decoding the full audio track. Record throughput, wall-clock for the whole file, and peak memory.
- **Mirror**: Worker + structured result object.
- **Validate**: Whole-file sampled pass on Mac ≤ 5 min with no crash; iPhone completes at least a 30-min file (report if it can't do 2 h).

### Task 4: Spike B — hits by sound (test-first)
- **Action**: `tdd-workflow`: tests with synthetic signals first (sharp clicks at known times inside noise, wind-like rumble, a steady music beat), then a detector (high-pass, onset strength, peak picking, minimum spacing) that returns hit timestamps with a confidence.
- **Mirror**: Tests pattern above.
- **Validate**: `npm test` — finds ≥ 95% of synthetic clicks within ±30 ms, rejects the rumble/beat cases; then run on the real session and eyeball 10 detections.

### Task 5: Spike C — on-court motion (test-first)
- **Action**: Motion energy per sampled frame from frame differencing, smoothed; optional rough court-area mask drawn by hand in the Lab (proper court detection is Milestone 2).
- **Mirror**: Tests pattern above.
- **Validate**: Unit tests on synthetic moving blocks; on real footage, motion curve visibly rises during rallies and falls at changeovers.

### Task 6: Spike D — rally segmentation and scoring (test-first)
- **Action**: Fuse hits (rhythm of 1–2 s spacing) and motion into rally clips: start ≈ 1.5 s before first hit, end ≈ 1 s after last hit or 2.5 s of silence; merge a fault + second serve into one point; drop clips with < 2 hits. Score against labels: recall (≥ 50% time overlap counts as found) and junk-clip rate.
- **Mirror**: Tests pattern above.
- **Validate**: `npm test` on synthetic timelines; real-session score shown in the Lab and written to `docs/feasibility.md`.

### Task 7: Spike E — fast cut export
- **Action**: Export the detected clips into one MP4 (and optionally one file per point) by copying compressed video/audio without re-encoding, cutting at the nearest keyframe; write output to disk in a streaming way.
- **Mirror**: Data-access pattern above.
- **Validate**: Output plays in QuickTime and iPhone Photos, audio in sync; export of a 2-hour session's rallies on Mac < 2 min.

### Task 8: Spike F — ML speed on GPU
- **Action**: (a) Convert the WASB tennis model to ONNX FP16 with `tools/export_wasb_onnx.py` (`pytorch-patterns`; `pytorch-build-resolver` agent if export fails). **Downloading the WASB weights requires the owner's OK first.** (b) Time GPU inference at 512×288 on Mac Chrome, Mac Safari, iPhone Safari; draw the predicted ball heatmap on 5 frames as a sanity check. (c) Time MediaPipe Pose on a crop of the near player.
- **Mirror**: Structured result object; explicit "no WebGPU" reporting with the slower fallback timed too.
- **Validate**: Numbers recorded per device; ball visibly marked on sanity frames; `mle-reviewer` agent reviews the export/conversion for correctness.

### Task 9: Results and decision
- **Action**: Write `docs/feasibility.md` (per-device table + pass/fail per gate) and ADR 0001 with the browser-vs-native decision. Update the PRD: Milestone 0 → complete, fill in measured TBD metrics, tick answered open questions.
- **Mirror**: `architecture-decision-records` skill.
- **Validate**: Owner reviews and agrees with the decision.

## Go / No-Go Gates
| Gate | Go if | If it fails |
|---|---|---|
| Long-file scan (Mac) | Sound + motion pass over 2 h ≤ 10 min | Try lower sampling rate; else native helper for scanning |
| Rally detection | Recall ≥ 80% and junk ≤ 20% before tuning (PRD target 90% / 10% is for Milestone 1) | Add pose-based serve detection earlier; re-plan Milestone 1 |
| Fast cut | Plays correctly, < 2 min on Mac | Re-encode path only; accept slower export |
| Ball tracker (Mac) | ≥ 25 frames/sec on GPU | Lower resolution or analyse only rally windows |
| iPhone | Lab runs; ≥ 5 frames/sec ball tracking on a short clip | Phone stays viewer-only (already planned for long sessions) |

Failing the Mac scan **and** Mac ball-tracker gates triggers the Tauri + native-engine path (PRD escape hatch).

## Validation
```bash
cd CourtSense
npm run typecheck
npm test
npm run build
python -I tools/export_wasb_onnx.py --check   # verifies ONNX output matches PyTorch on sample input
```
Manual: Lab run on Mac Chrome, Mac Safari, iPhone Safari via GitHub Pages; download each result JSON into `docs/feasibility.md`.

## Risks
| Risk | Likelihood | Mitigation |
|---|---|---|
| Owner's footage unavailable or atypical (handheld, side view) | Medium | Ask early; also test one public tennis clip for comparison |
| WASB conversion to ONNX hits unsupported operations | Medium | `pytorch-build-resolver`; fall back to TrackNetV3 (MIT) |
| iPhone Safari kills the tab on large files | Medium | Measure the largest file that works; phone stays viewer-only for sessions |
| Neighbouring-court sounds dominate | Medium | Motion fusion + hand-drawn court mask; record how often it happens |
| Keyframe spacing makes fast cuts too coarse | Low | Measure actual spacing; padding already planned |
| Spike code becomes messy and gets reused as-is | Medium | Only the tested pure modules carry forward; Lab UI is disposable |

## Acceptance
- [ ] All tasks complete
- [ ] `npm run typecheck`, `npm test`, `npm run build` pass
- [ ] Results recorded for Mac Chrome, Mac Safari and iPhone Safari
- [ ] Every gate marked pass/fail in `docs/feasibility.md`
- [ ] ADR 0001 records the browser-vs-native decision
- [ ] PRD updated (milestone status, measured metrics, answered questions)
- [ ] Conventions established here written down (no prior patterns existed to mirror)
