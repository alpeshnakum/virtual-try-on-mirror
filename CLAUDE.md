# Project Rules — Virtual Try-On Mirror

> These rules are MANDATORY. Follow them on every prompt, every file, every change.

---

## ⚡ Read This First

Before reading code or making changes, read these in order:

1. **`PROGRESS.md`**: what is done, in progress and pending, per phase.
2. **`CLAUDE_HISTORY.md`**: the last 2–3 session entries (recent decisions, open questions, gotchas).
3. **`docs/project-plan.md`**: the phase you are working on, including its tasks and exit gate.
4. **`docs/approach.md`**: how the live overlay works (only when touching tracking or rendering).

---

## 🔄 MANDATORY: Keep the Tracking Files Up to Date

**After EVERY task or significant change, with no exceptions and without asking, update these files as the last step:**

| File | What to update |
|---|---|
| `PROGRESS.md` | Tick completed items `[x]`, mark started items `[~]`, add new items for anything built or found that wasn't listed, update the `Last Updated` line at the top, record test/benchmark results |
| `CLAUDE_HISTORY.md` | Add or extend today's session entry: what was asked, what was done, decisions made (with reasons), problems hit and fixes, what is pending/blocked |
| `docs/project-plan.md` | Only when a decision, scope, phase task or estimate changes |
| `docs/phaseN-report.md` | Measurements and findings for the phase being worked on |
| `CLAUDE.md` | When work reveals a new rule, convention, gotcha or workaround future work must know |

Dates are always absolute (`2026-11-24`), never "today" or "yesterday". Times are always 12-hour with AM/PM (`4:08 PM`), in docs and in replies to the user.

---

## Project Overview

A live webcam "magic mirror": a person stands in front of the camera, picks a garment, and sees it drawn on their body in real time.

- **Approach:** Option A, a 2D pose-tracked overlay. MediaPipe body points plus person mask, with garment images (torso, sleeves, hood, collar layers) warped onto the body with WebGL.
- **App:** browser app (TypeScript + Vite) in Chrome kiosk mode.
- **Garments in scope:** t-shirts and shirts (half and full sleeve), hoodies, closed jackets. 8–10 at launch.
- **Phases:** 0–11, see `docs/project-plan.md`. Work strictly phase by phase; a phase is done only when its exit gate passes.

---

## 1. Hard Constraints

- **Zero cost, with one approved exception:** free and open-source tools only, except **Decart's Lucy virtual try-on API for Realistic mode** (user approved 2026-11-25: $0.02/s, pay-as-you-go). No other paid APIs or subscriptions. Check licenses before adding a dependency or model. Commercial-friendly licenses (MIT, Apache-2.0, BSD) are preferred; flag anything non-commercial (e.g. CC BY-NC).
- **Offline at runtime:** no CDN or network calls while the mirror runs, except Realistic mode's connection to Decart. The free overlay mode must keep working fully offline. MediaPipe wasm and models are served from the app's own `public/` folder.
- **Privacy:** camera frames never leave the PC and are never written to disk, except when the user explicitly takes a snapshot, and except that **Realistic mode streams the camera to Decart's cloud** while it is switched on (show a visible notice while it streams). Snapshots are deleted on session reset or after 1 hour at most.
- **Hardware budget:** must run on Intel i5-10400 + Intel UHD 630 (no NVIDIA), 14 GB RAM. Target ≥ 20 fps (ideal 30) with the full overlay; end-to-end latency < 200 ms.

---

## 2. Camera Setup & Gotchas

- **Camera:** OPPO F21 Pro (CPH2363, Android 14) over **USB** (Wi-Fi had ~1 s stalls), **back main camera `--camera-id=0`**, 1920×1080 @ 30 fps, via scrcpy 3.3.4 → v4l2loopback `/dev/video0` (`exclusive_caps=Y`) → Chrome sees it as "OPPO Webcam".
- **Display:** Samsung S22A33x, 22", 1920×1080 @ 60 Hz, landscape.
- **A stale `/dev/video0` reader blocks scrcpy.** Any leftover ffmpeg/Chrome reader makes a new scrcpy session hang at "Using camera '0'". Before starting the stream, check `fuser -v /dev/video0` and stop stale readers. Scripts that read the device must kill their reader on exit.
- **The phone's Camera app steals the camera.** Opening OPPO Camera evicts scrcpy ("Camera disconnected" → crash). Keep it closed while the mirror runs.
- **The phone must be unlocked when the camera starts.** After that the stream keeps running with the screen off.
- **Never store the phone PIN or the sudo password** in any file, script, commit or memory. Ask the user when one is needed.
- **Testing on a phone's own browser and camera:**
  - **Same Wi-Fi (any phone, incl. iPhone):** `npm run dev` (`tools/dev-server.mjs`) serves plain http on 5173 to this PC and redirects every other device to https on 5174, using a self-signed certificate (`scripts/dev-cert.sh` → git-ignored `app/.cert/`, regenerated when the PC's IP changes). Phone browsers only allow the camera on https or localhost, so the phone must accept the certificate warning once. A single port can't serve both protocols here: Node's TLS reads the raw socket handle, so sniffing the first byte and re-emitting hangs the handshake. The firewall (ufw) is inactive; rules allowing 192.168.29.0/24 to 5173 and 5174 exist in case it is turned on.
  - **USB (Android):** `npm run phone` uses `adb reverse tcp:5173 tcp:5173` so the phone opens `http://localhost:5173`.
  - Touch devices default to the front camera (`?camera=front|back` overrides). The editor's save endpoint only accepts requests from this PC (loopback), even on the LAN server.
  - The Android phone's browser and scrcpy can't share its camera; stop the `webcam` stream first.
- **Never upload the `<video>` element to WebGL per frame** (`texImage2D(video)`): camera frames are in CPU memory and it blocked ~15 ms a frame. Use the view canvas the video is already drawn on (GPU copy).
- **Never `pkill -f <pattern>` where the pattern appears in your own command line** (e.g. `pkill -f 'vite --port 5199'`): it kills the shell running it (exit 144). Kill by pid from `ss -ltnp` instead.
- **Realistic mode (Decart):**
  - `GET /__api/decart-token` (Vite plugin in `app/vite.config.ts`) reads `DECART_API_KEY` from `app/.env` on every request. It mints 60 s client tokens limited to `lucy-vton-3.6`, the page's origin and a 615 s session.
  - Decart's video connection (LiveKit) **stops the camera track it is given on disconnect**, so always pass a clone of the camera track, and keep the SDK's own retries off (they would reuse the stopped track).
  - The SDK chunk loads only when Realistic mode connects, so the overlay mode makes no network calls.
  - Test real sessions sparingly ($0.02/s).
- The user's own `webcam` shell script (outside this repo) can also start the stream; it asks for connection, camera and display mode interactively.

---

## 3. Code Rules

- TypeScript `strict`. Run `npx tsc -p .` before declaring work done.
- No comments unless the *why* is non-obvious. No docstrings.
- Minimal diffs; only change what the task needs. No dead code, no backwards-compat shims, no premature abstractions.
- Keep the render loop allocation-free where possible (reuse buffers/typed arrays), since performance is a hard requirement.
- Garment anchors and polygons are in `cutout.png` pixels, so never regenerate a cutout that already has anchors (the pipeline refuses without `--force`). Left/right is always the wearer's: image right on a front-view photo.
- Background removal uses rembg `birefnet-general` (MIT) in a Python 3.12 uv venv (system Python 3.14 has no onnxruntime wheels). Keep onnxruntime's memory arena disabled: with it on, peak RAM hit 10.3 GB of 14 GB and the PC swapped. Never use BRIA RMBG models (non-commercial).
- Some source photos carry EXIF rotation or an Adobe RGB profile; the pipeline normalises both, so don't bypass it with hand-made cutouts.
- Large binary assets (models, wasm, garment source images) are **not committed**. They are downloaded by setup scripts into git-ignored folders.
- Test captures that may contain people (`results/*.png|jpg`) are never committed.

---

## 4. Verification

- Every phase has an exit gate in `docs/project-plan.md`. Measure it; don't estimate it. Record numbers in `docs/phaseN-report.md` and `PROGRESS.md`.
- Performance claims need a benchmark run (`spike/benchmark/` or the app's debug overlay), with the person actually in frame. With nobody in frame the pose detector runs every frame and numbers are not representative.
- Before asking the user to do something physical (stand in frame, point the camera, plug in the phone), prepare everything first and ask once with clear numbered steps.
- Without the phone, test with Chrome's fake camera: `FAKE_VIDEO=<clip> node tools/launch.mjs stats 15`. Chrome names the device after the file path, so keep clips in a folder whose name contains `fake` or the app's camera filter rejects them. Test clips of people stay outside the repo.
- Physical tests must show a live camera preview and start only when the user clicks (`node run.mjs guided <label>`). Never start them on a fixed timer: the user can't see where to point the phone or when to be ready.

---

## 5. Git Rules

- **Branch flow (best practice, set 2026-11-24):**
  - `main` is the stable branch and only changes through merged pull requests.
  - All work is done on the `development` branch. For bigger pieces, use short-lived `feat/*` or `fix/*` branches off `development` and merge them back with a PR.
  - When a piece of work is ready: push `development`, open a PR `development` → `main` with `gh pr create`, check it, then merge it with `gh pr merge`. Keep `development` up to date with `main` afterwards.
  - Never commit directly to `main`.
- GitHub account: `alpeshnakum` (`gh auth switch --user alpeshnakum`).
- Finishing a piece of work includes committing on `development`, pushing, opening the PR and merging it (user approved this flow for everything on 2026-11-24).
- Conventional commits, subject ≤ 50 characters (e.g. `feat(tracking): add one euro smoothing`).
- Never amend published commits; always make a new commit.
- Never skip hooks (`--no-verify`). Never force-push `main`.
- No AI/assistant attribution anywhere: no `Co-Authored-By` trailers or "generated with" lines in commits, PRs, issues or code.
- Never commit secrets, `.env` files, the phone PIN, or captured images of people. The Decart API key lives only in git-ignored `app/.env` and is used server-side to mint short-lived client tokens; it must never reach the browser bundle, logs or docs.

---

## 6. File Organization

| Type | Location |
|---|---|
| Progress tracker | `PROGRESS.md` |
| Session log | `CLAUDE_HISTORY.md` |
| Phase plan | `docs/project-plan.md` |
| Technical approach | `docs/approach.md` |
| Phase reports | `docs/phaseN-report.md` |
| Phase 0 benchmark spike | `spike/benchmark/` |
| Mirror app | `app/` (`src/` code, `tools/launch.mjs` Chrome launcher, `results/` test output) |
| Garment image candidates | `docs/garment-candidates.md` |
| Garment format | `app/src/garment.ts`; data in `app/public/garments/<id>/garment.json` (+ git-ignored `source.*`, `cutout.png`) |
| Garment Editor | `app/editor.html`, `app/src/editor/`; layer split in `app/src/garment-layers.ts` |
| Garment photo pipeline | `app/scripts/prepare-garments.sh`, `app/tools/garment-prep/` (Python venv + rembg, git-ignored) |
| 3D try-on (three.js) | `app/src/three/` (`try-on.ts` mode, `rig.ts` procedural skinning, `pose.ts` landmarks → bones, `hands.ts`); models in `app/public/models3d/` (`index.json`, `<id>.json`; GLBs git-ignored, made by `app/tools/prepare-model.mjs`) |

---

## 7. Quick Reference

```bash
# phone camera → /dev/video0 (phone unlocked, Camera app closed)
fuser -v /dev/video0   # must show no stale readers first
scrcpy -s <usb-serial> --video-source=camera --camera-id=0 --camera-size=1920x1080 \
  --camera-fps=30 --no-audio --v4l2-sink=/dev/video0 --no-playback

# mirror app
cd app && npm install && npm run dev        # http://localhost:5173 (?debug, ?test, ?mode=3d[&model=hoodie|coat-leather]); phones on Wi-Fi: http://<PC-IP>:5173 → https :5174
npm run mirror                              # Chrome full screen on the app (starts the full dev server if needed, so phones on Wi-Fi work too)
npm run gate                                # guided Phase 1 gate test → results/phase1-gate.json
npm run phone [-- back]                     # Android over USB via adb reverse (stop the webcam stream first)
node tools/launch.mjs stats 15              # print live fps/state stats for 15 s
FAKE_VIDEO=pattern node tools/launch.mjs stats 15   # without the phone (Chrome test pattern, or a .y4m/.mjpeg file)

# garments
npm run garments [-- --force <id>]          # download photos + rembg cutouts (never overwrites a cutout without --force)
# editor: npm run dev → http://localhost:5173/editor.html (?id=<id>); saves garment.json via a dev-only endpoint

# phase 0 benchmark
cd spike/benchmark && npm install && npm run dev
node run.mjs guided <label>                  # preview + click-to-start latency and benchmark
node run.mjs bench <label> ["only=0,3,11"]   # configs by index, see src/main.ts
node run.mjs latency <label>
python3 monitor.py <minutes> <label> <adb-serial>
```
