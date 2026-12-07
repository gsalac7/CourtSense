# CourtSense — Tennis Session Analyzer (Browser)

## Problem
Recreational and club players who film their tennis on a phone end up with hours of footage that is mostly downtime, so it rarely gets watched. They get no objective feedback on line calls, shot patterns, or what their strokes actually look like. The paid alternative (SwingVision) is subscription-based and iPhone-only; general video editors don't understand rallies or a tennis court. Left unsolved, the footage — and the improvement it could drive — is wasted.

## Evidence
- Assumption — needs validation via prototype: run the rally cutter on one of the owner's real 2-hour sessions and measure points found, junk clips, and time saved vs. manual trimming.
- Assumption — needs validation via usage: owner reviews sessions with the tool at least weekly once it exists.

## Users
- **Primary**: The owner — a recreational/club player who records practice and match sessions on an iPhone (typically a fixed position behind the baseline), and reviews on a Mac or phone. Trigger: finishing a session and wanting to rewatch just the points, or check a stroke or call.
- **Later / possible**: Friends and hitting partners of the owner using the same link.
- **Not for**: Coaches running multi-player programs, broadcast/pro analysis, officiating, or anyone needing certified line-call or speed accuracy.

## Hypothesis
We believe **automatic rally cutting plus court-aware analysis running in the browser** will **turn unwatched session footage into quick, useful review** for **recreational players who film themselves**.
We'll know we're right when **a 2-hour session becomes a rally-only video that captures ≥90% of real points with ≤10% junk clips, processed in under 15 minutes on an Apple Silicon Mac, and the owner reviews sessions with it at least once a week.**

## Success Metrics
| Metric | Target | How measured |
|---|---|---|
| Rally recall (real points captured, serve → rally end) | ≥ 90% | Hand-labelled reference session vs. detected clips |
| Junk clips (detected clips that aren't points) | ≤ 10% | Same labelled reference session |
| Processing time, 2-hour session, Apple Silicon Mac | < 15 min | Timed runs on owner's sessions |
| Court found automatically (no manual corner fix) | TBD — needs validation via prototype on owner's footage | Share of clips needing manual correction |
| Line-call agreement with careful human review | TBD — needs validation via labelled bounces | Labelled bounce set |
| Habit: sessions reviewed with the tool | ≥ 1 per week over 4 weeks | Owner self-report / local usage log |

## Scope
**MVP** — Upload a session or rally video; works offline with no account. Automatically find rallies (serve to rally end), review them on a timeline with adjustable in/out points, and export a trimmed video quickly without re-encoding. Detect court lines (with a drag-the-4-corners fallback) and show a top-down mini-court.

**Out of scope**
- Live recording or real-time analysis during play — uploaded video only.
- Accounts, cloud storage, or sync — everything stays on the device.
- Multi-camera input and doubles-specific stats — singles, single camera first.
- AI coaching advice — the tool shows what happened, not how to fix it.
- Native Mac/iPhone app — kept as an escape hatch only if browser performance tests fail.
- Certified/official line-call or ball-speed accuracy — always labelled as estimates.

## Delivery Milestones
<!-- Business outcomes, not engineering tasks. /plan turns each into a plan. -->
<!-- Status: pending | in-progress | complete -->

| # | Milestone | Outcome | Status | Plan |
|---|---|---|---|---|
| 0 | Feasibility check | Owner's real footage proves processing speed, rally detection by sound/motion, and quick cutting are viable in the browser on Mac and iPhone (go/no-go for browser vs. native) | in-progress | `.claude/plans/milestone-0-feasibility.plan.md` |
| 1 | Session cutter (MVP) | Drop in a 2-hour session, review detected rallies on a timeline, export a rally-only video | pending | — |
| 2 | Court view (MVP) | Court lines detected and overlaid, with manual fix, plus a top-down mini-court | pending | — |
| 3 | Ball tracking & line calls | Ball path, bounces, hits, and in/out calls shown on video and mini-court; rally cuts become precise (serve start, rally end) | pending | — |
| 4 | Stats & players | Shot counts, rally lengths, bounce map, player positions/heatmap, estimated ball speed | pending | — |
| 5 | Animations & replays | Ball trails, shot arcs, line-call slow-motion replays, animated mini-court and stat cards | pending | — |
| 6 | 3D swing & stroke recognition | Strokes labelled (e.g. topspin/slice/flat forehand, backhand) with a 3D model in sync with the video | pending | — |
| 7 | 60fps & polished export | Optional smooth 60fps output and export with overlays / split-screen 3D | pending | — |

## Open Questions
- [ ] Personal project or public? (If public, every model and library must be permissively licensed — no AGPL or unlicensed weights.)
- [ ] Typical filming setup: tripod behind baseline vs. side vs. handheld; 30fps or 60fps?
- [ ] Singles only, or doubles too?
- [ ] Owner's dominant hand (affects forehand/backhand recognition).
- [ ] 3D model: mirror the owner's own swing, show a reference stroke, or both side by side?
- [ ] Is sound reliable for finding hits at the owner's usual courts (neighbouring courts, wind, music)?

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Browser processing too slow for 2-hour sessions | Medium | High | Milestone 0 go/no-go; Mac-first for long sessions; native wrapper as escape hatch |
| Rally detection fooled by neighbouring courts, drills, or warm-ups | Medium | Medium | Combine sound with on-court motion; serve-start requirement; human review step |
| Court detection fails on clay, worn lines, or partial views | Medium | Medium | Manual 4-corner fallback always available |
| Ball speed and line calls inaccurate from a single camera | High | Medium | Label as estimates; encourage 60fps filming |
| iPhone memory/battery limits on long files | Medium | Medium | Treat phone as viewer for long sessions |
| Licensing conflicts with best available models | Medium | High (if public) | Use only permissively licensed models; decide personal vs. public early |
| 60fps interpolation garbles the fast ball | High | Low | Treat 60fps as optional, late milestone |

---
*Status: DRAFT — requirements only. Implementation planning pending via /plan.*
