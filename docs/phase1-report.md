# Phase 1 Report — Live Tracking Foundation

Status: **in progress** (started 2026-11-24). Built and checked without the phone; the exit gate test needs the user in front of the camera.

## What was built (`app/`)
| Part | File | Notes |
|---|---|---|
| Scaffold | `package.json`, `scripts/setup-assets.sh` | Vite + TypeScript (strict). `npm install` copies the MediaPipe wasm and downloads pose full/lite + selfie segmenter into `public/` (git-ignored, offline at runtime) |
| Camera | `src/camera.ts` | Picks the "OPPO Webcam" device at 1280×720 @ 30. If frames stop for 2 s or the track ends, it **closes the device** (an open reader blocks scrcpy from restarting) and retries every 3 s |
| Tracking | `src/tracker.ts` | Pose Landmarker full + selfie segmenter, both GPU, sharing one WebGL canvas (Phase 0 winner: 29.4 fps). The person mask is read back only every 6th frame (or every frame in mask/test mode) at 160×90 for coverage and the debug tint |
| Smoothing | `src/one-euro.ts` | One Euro filter on all 33 points in display pixels; allocation-free. min cutoff 0.8 Hz, beta 0.007, derivative cutoff 1 Hz (`src/config.ts`) |
| Framing states | `src/body-state.ts` | none · partial · tooClose · tooFar · sideways · tracked. Switches to "tracked" after 150 ms, to anything else after 400 ms, so messages don't flicker |
| Guidance | `src/main.ts` | Big text: "Step into the frame", "Move to your left/right", "Step back", "Come closer", "Face the camera", "Camera disconnected · reconnecting…". Directions account for the mirrored view |
| Display | `index.html`, `src/main.ts` | Each processed frame is drawn to a full-screen canvas, mirrored with CSS, so video and tracking stay in sync (needed for garments in Phase 3) |
| Debug overlay | `src/debug.ts` | `d` toggles: smoothed skeleton (green), raw points (red), fps, pose/seg ms, state, shoulder width, mask coverage, camera status. `m` shows the person mask |
| Gate test | `src/gate-test.ts`, `tools/launch.mjs` | `npm run gate`: click Start, stand still 10 s, then 3 rounds of walking out and back in. Saves `results/phase1-gate.json` |

## Checks so far
- `tsc` strict: clean.
- Chrome test pattern instead of the phone (`FAKE_VIDEO=pattern node tools/launch.mjs stats 12`), 2026-11-24: camera "live" at 1280×720, state "none", **17.5–19.7 fps** with nobody in frame (pose detector re-runs every frame, 38–48 ms). With a person tracked, Phase 0 measured ~29 fps for the same models.

## Exit gate (to measure)
- Standing still 10 s: smoothed shoulders/elbows/hips ≤ 1.5 px per frame on average and ≤ 4 px at p95 (1920×1080).
- Walk out and back in, 3 rounds: tracked again < 500 ms after the body is back in frame.
