# Virtual Try-On Mirror

A live "magic mirror" for clothes. A phone camera (used as a webcam) films the person standing in front of a monitor. The app tracks their body in real time and draws the selected t-shirt, shirt, hoodie or jacket on them, following their movements.

- **Free:** open-source tools only, no paid APIs.
- **Offline:** everything runs on the local PC; camera frames never leave the machine.
- **Runs on modest hardware:** Intel i5-10400 with Intel UHD 630 graphics, no NVIDIA GPU needed.

## Status

Phase 0 (setup, camera pipeline and feasibility spike) is complete. Phase 1 (live tracking foundation) is in progress. See [`PROGRESS.md`](PROGRESS.md).

## Run the mirror

```bash
cd app
npm install          # also downloads MediaPipe models and wasm into public/
npm run mirror       # starts the app and opens Chrome full screen (close the window to quit)
npm run gate         # guided Phase 1 test: stand still, then walk out and back in
npm run dev          # app server: http://localhost:5173 on this PC, and http://<PC-IP>:5173 for phones on the Wi-Fi
```

Keys: `d` debug overlay · `m` person mask · `f` full screen.

**On a phone on the same Wi-Fi (e.g. iPhone):** run `npm run dev` and open the "Phone on the Wi-Fi" address it prints, e.g. `http://192.168.29.26:5173/?debug`.
- The phone is switched to `https://…:5174` automatically, because phone browsers only allow the camera on https pages.
- The certificate is self-made, so the phone warns once. On iPhone Safari tap *Show Details → visit this website → Visit Website*, then *Allow* the camera.
- Phones use the front camera; add `?camera=back` for the back camera.
- The editor's Save only works from this PC.
- An Android phone on USB can use `npm run phone` instead, which needs no certificate.

## 3D try-on test (three.js)

Real 3D garment models (`.glb`) placed on the person and moved with their shoulders, arms, turning and leaning. Free and offline; looks like a good AR filter, not photo-real.

```bash
cd app
npm run models3d     # once: prepares ../Coat leather.glb and ../hoodie.glb into public/models3d/ (git-ignored)
npm run mirror       # then press 3 for 3D mode (or open http://localhost:5173/?mode=3d); ←/→ switches coat / hoodie
```

The source `.glb` files are not in git; keep them in the repo root (or pass their paths to `npm run models3d`). The hoodie is CC BY 4.0 (yogaminggames, Sketchfab). The coat is Tripo AI output, so the owner must confirm its license.

## Prepare garments

```bash
cd app
npm run garments     # downloads the catalog photos and removes their backgrounds (first run sets up Python + rembg)
npm run dev          # then open http://localhost:5173/editor.html
```

In the editor: `1` anchors · `2` sleeve/hood outlines · `3` erase leftovers (hangers, hands) · wheel zoom · Space+drag pan · `Ctrl+Z` undo · `Ctrl+S` save. Each garment's `garment.json` is committed; photos and cutouts stay local.

## How it works

1. An Android phone streams its camera to the PC with [scrcpy](https://github.com/Genymobile/scrcpy) into a virtual webcam (`v4l2loopback`).
2. A browser app (Chrome kiosk mode) reads the webcam.
3. [MediaPipe](https://ai.google.dev/edge/mediapipe/solutions/guide) finds 33 body points, the person outline and hands every frame.
4. The garment image is split into torso and sleeves and warped onto the body with WebGL.
5. Hand gestures switch garments and take snapshots.

Details: [`docs/approach.md`](docs/approach.md). Phase-wise plan: [`docs/project-plan.md`](docs/project-plan.md).

## Hardware setup

| Item | Used here |
|---|---|
| PC | Ubuntu (Wayland), Intel i5-10400, Intel UHD 630, 14 GB RAM |
| Camera | OPPO F21 Pro (Android 14) over USB, back main camera |
| Display | Samsung S22A33x, 22", 1920×1080 |

Start the phone camera as a webcam (phone unlocked, its Camera app closed):

```bash
scrcpy -s <usb-serial> --video-source=camera --camera-id=0 --camera-size=1920x1080 \
  --camera-fps=30 --no-audio --v4l2-sink=/dev/video0 --no-playback
```

Requires `v4l2loopback` loaded with `exclusive_caps=1` so Chrome detects the device.

## Repository layout

| Path | Contents |
|---|---|
| `app/` | The mirror app (TypeScript + Vite): camera, tracking, smoothing, guidance, debug overlay |
| `spike/benchmark/` | Phase 0 benchmark page: camera fps, MediaPipe speed, latency test, stream stability monitor |
| `docs/` | Plan, approach, phase reports |
| `PROGRESS.md` | Progress tracker per phase |
| `CLAUDE.md` | Project rules and conventions |
| `CLAUDE_HISTORY.md` | Session-by-session work log and decisions |

## Phase 0 benchmark

```bash
cd spike/benchmark
npm install          # also downloads MediaPipe models and wasm into public/
npm run dev          # http://localhost:5173
node run.mjs guided phase0-person  # live preview; click to start the latency test and benchmark
node run.mjs bench full            # full benchmark (stand in front of the camera)
node run.mjs latency latency-usb   # latency test (point the camera at the monitor)
python3 monitor.py 60 stability-usb-60min <usb-serial>   # 60-minute stream stability log
```

Results are written to `spike/benchmark/results/`.
