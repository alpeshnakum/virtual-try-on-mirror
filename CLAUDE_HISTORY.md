# 🕘 Session History

Chronological log of every working session: what was asked, what was done, decisions and why, problems and fixes, and what is pending. Newest session at the bottom. Update it at the end of every task (see `CLAUDE.md`).

---

## 2026-11-23 — Session 1: Requirement, feasibility, direction change

**Asked**
- Build a self-hosted AI virtual try-on platform from a product requirement: upload a photo, pick a garment, get a realistic image of yourself wearing it.

**Done**
- Checked the PC: no NVIDIA GPU (Intel UHD 630), 14 GB RAM, i5-10400, 28 GB free disk.
- User asked for a **totally free** setup, so paid try-on APIs were ruled out.
- Started a photo-based build with the open CatVTON model (its GitHub repo is gone; code is on the Hugging Face Space `zhengchong/CatVTON`): worker install, draft inference server, Next.js scaffold.
- **User stopped the build:** they wanted to know feasibility and requirements first, not code. Answered: possible for free with CatVTON, slow on this CPU (minutes per image), non-commercial license.
- **User changed direction:** wants **live camera** try-on (stand in front of a camera, see the shirt on yourself), not photo upload.
- Compared live options:
  - A. 2D pose-tracked overlay: free, real-time on this PC.
  - B. 3D garment models: hours of modelling per garment.
  - C. Live AI video: only paid hosted services, e.g. Decart Lucy VTON at ~$0.02/s.
- **Option A chosen** and saved (now `docs/approach.md`).

**Decisions**
- Free only; live camera; Option A.

**Lessons**
- When given a requirement document, confirm whether the user wants a feasibility answer or a build before writing code.

---

## 2026-11-24 — Session 2: Plan, decisions, Phase 0 start, repository

**Asked**
- Explain MediaPipe; create a phase-wise project plan; then update it with decisions; then do Phase 0; then prepare the repo with progress tracking files and push to GitHub.

**Done**
- Explained MediaPipe (free Google on-device library: 33 pose points, person mask, hands; Apache-2.0).
- Project plan v1, then **v2** (`docs/project-plan.md`, Phases 0–11) with the user's answers:
  - browser app
  - OPPO phone as webcam
  - monitor
  - 6–10 garments incl. shirts, t-shirts, hoodies, half/full sleeve, jackets
  - no product photos, so source online
  - user said "do whatever recommended" for the rest
- Recommended defaults:
  - USB for daily use
  - gestures as main input
  - snapshots local and auto-deleted
  - delete photo-approach leftovers
  - online images with CC/free licenses logged (Google images only for private testing)
- **Phase 0 work:**
  - Deleted all photo-approach code and ~5 GB model cache.
  - Found the monitor is a Samsung S22A33x, **22"** (user thought 36").
  - Verified Chrome uses the real Intel GPU.
  - Read the phone camera list; chose back main camera id 0.
  - Built the benchmark spike (`spike/benchmark/`). Smoke run had nobody in frame (camera pointed at the ceiling): pose full GPU 14.5 fps, not representative.
  - Wi-Fi 10-minute stability: avg 29.8 fps, 2 stalls ~1 s, battery drain ~20%/hour.
  - User switched to USB (steadier fps) and approved the back camera.
- **Problems and fixes:**
  - The back camera stream hung at "Using camera '0'". Root cause: the 10-minute monitor's ffmpeg reader was orphaned and kept `/dev/video0` busy. Fixed `monitor.py` to kill its reader on exit.
  - Before finding that, the phone was rebooted (probably unnecessary) and unlocked over adb.
  - The OPPO Camera app opened and evicted the stream ("Camera disconnected"). Closed it; stream restarted fine.
  - The user shared the phone PIN in chat for adb unlocks. Deliberately **not stored** anywhere.
- USB 60-minute stability run started in the background.
- Phase 0 paused: user is at the office. The benchmark with a person in frame and the latency test need them.
- Repository prepared:
  - removed unwanted code
  - moved plans into `docs/`
  - added `README.md`, `CLAUDE.md`, `PROGRESS.md`, `CLAUDE_HISTORY.md`, `.gitignore`
  - models/wasm are downloaded by `npm install` instead of being committed
- GitHub: user switched `gh` to account `alpeshnakum`; repo created and initial commit pushed to `main`.

**Decisions**
- USB connection; back camera `--camera-id=0`; 22" monitor layout.
- Git flow from now on: all work on the `development` branch, merged to `main` through pull requests (see `CLAUDE.md` §5).

- After the push, the USB stability run ended at 42.6 min when the phone was unplugged. Result: 29.9 fps avg, 0 stalls, no throttling. Battery held at 20% on the PC port (consumption ≈ charge). Partial results saved; committed on `development` and merged to `main` through the first pull request.

- Afternoon: user started the stream with their own `webcam` script (USB, back camera, headless) and asked to run the tests.
  - First try ran on fixed timers (latency at +60 s, benchmark 2 min later). The user didn't know what to do or where to point the phone, so the latency run saw no screen (contrast 0, bogus 16.7 ms samples). Stopped it and deleted that result.
  - User asked for clear instructions first and a camera preview. Reworked the test page: live mirrored preview, big yellow step text, tests start only on a button click with a countdown, and a latency run that can't see the screen is rejected. `node run.mjs guided <label>`.
  - Results: latency median 116.7 ms (p90 150); pose full + seg GPU 720p 29.4 fps with the person tracked 98.6% of frames. Both exit gate numbers pass.
  - Hand tracking is the costly part (27–36 ms, drops to ~17 fps). It should not run every frame; decide the gesture approach in Phase 7.
  - Started the full 60-minute USB stability run with the phone in place (battery 83%).

**Lessons**
- Before a physical test, tell the user the steps and let them start it themselves. Fixed timers left them guessing.

- User asked for all times in 12-hour format with AM/PM. Applied to docs and replies; rule added to `CLAUDE.md`.
- The user moved the phone mid-run (couldn't hold it for an hour); the cable stayed in and the stream didn't drop.
- 60-minute USB run finished at 5:08 PM: 30.1 fps avg, min 29.4, 0 stalls, battery 83% → 75%, max 43.6 °C, no throttling. **Phase 0 exit gate passed.**
- Plan updated with the measured pipeline: pose full + selfie segmentation on GPU at 720p; multiclass dropped; hand tracking only when needed.

- **Phase 1 started** (user: "continue with the next phase and commit and push everything"; mid-way: "use multiple agents" and "commit and push time to time").
  - Built `app/`:
    - camera with auto-reconnect that releases `/dev/video0` while waiting
    - pose full + selfie segmentation on GPU
    - One Euro smoothing
    - framing states with big guidance text (mirror-aware left/right)
    - debug overlay
    - guided gate test (`npm run gate`)
    - Chrome launcher with fake-camera support
  - Gate criteria made measurable in the plan: ≤ 1.5 px/frame avg and ≤ 4 px p95 standing still; recovery < 500 ms.
  - Parallel agents:
    - **Code review:** 2 bugs and 8 risks found and fixed. Two points were rejected after checking: the left/right wording is correct for a mirror, and 720p capture is intentional (Phase 0 gate).
    - **Test clips:** a Wikimedia CC BY-SA photo turned into still and walk-in/out clips. They stay in the scratchpad, never committed.
    - **Garment shortlist:** 24 candidates, 10 starred, in `docs/garment-candidates.md`. This is Phase 2 groundwork done early because it doesn't touch the camera.
  - Fake-camera results: still clip smoothed jitter 0.1 px/frame (raw 0.4), 25–29 fps; walk clip recovery 250–317 ms.
  - Gotcha: Chrome's fake camera is named after the file path, so test clips must be in a folder containing `fake` (documented in `CLAUDE.md`).
  - Commits pushed to `development` after each step.
- User ran `npm run mirror` without the dev server and got `ERR_CONNECTION_REFUSED`. The launcher now starts the Vite server itself when nothing is listening on 5173 and stops it on exit, so one command runs the mirror.
- Seen in the Phase 0 benchmark screenshot: the "person" test was done sitting close to the camera at the office desk, with coworkers in the background. Fine for the speed numbers. But other people in view will break the Phase 1 walk-out rounds, because the pose detector finds them instead.

**Pending**
- Phase 1 exit gate with the real camera: phone on USB, `npm run gate`, stand still 10 s, walk out/in 3×, then restart the stream to check auto-reconnect. Needs nobody else in view.
- User to pick 8–10 garments from `docs/garment-candidates.md`.
- Carried forward from Phase 0: a charger or powered hub so the phone holds charge all day; final physical setup (mount ~1.3 m, front light).

---

## 2026-11-25 — Session 3: Garment catalog approved, Phase 2 started

**Asked**
- "what is next?" → told the user the Phase 1 gate test (needs them and the phone) and the garment pick. User answered "use the starred ones".

**Done**
- Recorded the launch catalog: the 10 starred images in `docs/garment-candidates.md`. First three for Phase 3: tee-white, tee-black-print, shirt-madras (CC BY-SA, local use only until replaced).
- **Phase 2 started before the Phase 1 gate passed.** Reason: the garment pipeline does not depend on tracking quality, and the gate is only waiting on the user being in front of the camera. Phase 1 stays open until that test passes.
- Defined the garment format (`app/src/garment.ts`):
  - `garment.json` is committed: metadata, license and attribution, crop, erase polygons, layer polygons and anchors.
  - Coordinates are in cutout pixels.
  - Left/right means the wearer's (image right on a front photo).
  - The torso layer is everything outside the other layer polygons, so only sleeves/hood/collar need drawing.
  - Source photos and cutouts are downloaded/generated by script and never committed.
- Two helpers started in parallel: the photo pipeline (download + rembg + trim) and the Garment Editor (anchors, layers, erase, preview, save).
- User asked how to run the project (same 2-terminal steps: `webcam`, then `npm run mirror`), then set a hard stop: "do until 2 PM today… commit and push everything and update all the required docs", and asked again to use multiple agents.
- **Results by 1:20 PM:**
  - **Photo pipeline:** `npm run garments`. BiRefNet `birefnet-general` (MIT) beat u2net, isnet and birefnet-lite on all 10 photos.
    - Speed: ~21 s per image on CPU.
    - The onnxruntime memory arena had to be disabled: peak RAM was 10.3 GB and the PC swapped.
    - EXIF rotation and the Adobe RGB profile are normalised.
  - **Garment Editor** (`/editor.html`): built by a helper and checked with an automated click-through on a synthetic tee.
  - **Code review** by another helper: 9 medium risks, 6 fixed. The save endpoint is now same-origin, JSON-only and atomic; `--force` refuses garments with anchors unless `--discard-edits` is given.
  - **First 3 garments ready:** three helpers worked one garment each, placing anchors and polygons from the alpha channel and checking them visually in the editor.
    - tee-white and shirt-madras (with a collar layer) are clean.
    - **tee-black-print is a back-view photo:** the print will show on the wearer's front. Fine for testing; replace with a front photo later.
- Problems:
  - A temporary test garment folder, created and deleted by the editor helper, made one pipeline run end with "file not found" after all garments had finished. Harmless.
  - One helper briefly emptied a `garment.json` with a bad Python write and restored it at once.
- Committed and pushed after every step; merged to `main` at the end of the session.

- 2:43 PM onward: user confirmed Phase 2 is not fully closed (≤ 10-minute hand timing pending). User tried `http://192.168.29.26:5173` and got ERR_CONNECTION_REFUSED: the dev server only listens on 127.0.0.1, and Chrome would block the camera on a plain-http LAN address anyway. User then asked to test on the phone: added `npm run phone` (adb reverse over USB, phone opens `http://localhost:5173/?camera=front`, a secure context), `?camera=front|back`, a canvas that follows portrait video, and responsive text. The PC path was re-checked on the Chrome test pattern.
- User asked what Phases 1 and 2 include, since the mirror only shows messages like "Step back". Explained: Phase 1 is tracking only (press `d` to see it); Phase 2 is the garment prep tools (`/editor.html`); shirts first appear on the body in Phase 3.
- User wanted plain `http://192.168.29.26:5173` on an iPhone over Wi-Fi rather than USB. Explained that iPhone browsers block the camera on plain http, so added `npm run lan`: https on the LAN with a self-signed certificate (regenerated when the PC's IP changes), front camera by default on touch devices, and the editor's save endpoint limited to loopback. Verified from the LAN address that the page and model load and that saving is refused. `ufw` is active, so the user must open port 5173 for the 192.168.29.0/24 network once (needs sudo).
- User then asked for no extra commands: run `npm run dev`, open `http://192.168.29.26:5173` on the iPhone, done. They also gave the sudo password so I could run the firewall command; I used it once and never stored it.
  - ufw turned out to be **inactive** (INPUT policy ACCEPT), so the firewall was never the blocker; the allow rule is in place in case it is enabled.
  - Replaced `npm run lan` with a custom dev server (`tools/dev-server.mjs`): http on 5173 for this PC, and Wi-Fi devices redirected (307) to https on 5174.
  - A first attempt served both protocols on one port by sniffing the first byte; HTTPS hung, because Node's TLS reads the socket handle directly.
  - Verified with curl and with Playwright as the PC and as an emulated phone: redirect, secure context, camera live, Vite live reload connected, LAN save refused.
- Gotcha repeated: `pkill -f 'vite --port 5199'` killed my own shell (exit 144), because the pattern was in its command line. Added to `CLAUDE.md`: kill by pid.
- **Phase 3 (from 3:05 PM), parallel helpers:**
  - Overlay renderer and fit: WebGL2, torso and sleeve grids, layer order, ←/→ switching, `g` hides; 28–30 fps with the overlay on.
  - Motion test clips (Mixkit free license) plus `shots` and `overlay` launcher modes.
  - Phase 3 gate test (`?test=overlay`: fps, spill off the person mask, torso coverage per garment × pose).
- **The user rejected the overlay's look.** They sent a screenshot of the flat tee pasted over a person with arms behind his back: "totally low level", compared with an Instagram video.
  - The video shows **Decart's Anywear** (anywear.decart.ai), a live generative AI video try-on: the cloud model redraws the person wearing the garment every frame.
  - Checked pricing: Lucy VTON 3.6 realtime is $0.02/s at 720p (~$72/hour), with free credits for new accounts. The SDK `@decartai/sdk` is MIT. No open real-time alternative was found.
  - Asked the user; **they chose to add a Decart-based Realistic mode**, keeping the overlay as the free offline fallback.
  - Updated the plan (decision 10) and CLAUDE.md (one approved paid API, internet and cloud streaming only in Realistic mode, key only in `app/.env`).
  - Started a helper on the integration: token endpoint, SDK client, cost control, privacy badge.
- Also found: `--start-fullscreen` doesn't take effect on this desktop (Chrome opens ~900×950), so `npm run mirror` isn't truly full screen; `f` in the page still works.
- **Realistic mode built** (helper). Key parts:
  - token endpoint
  - SDK client with a cloned camera track (LiveKit stops the track it is given)
  - garment image on white plus a prompt
  - live garment switching
  - cost control (stream only while someone is in frame, 15 s pause, 10-minute cap)
  - privacy and cost badge
  - fallback to the overlay
- Tested without spending money: no key, a bogus key, an invalid token against the real SDK, and a mocked full session. No real session yet: the owner still has to create a Decart account and put `DECART_API_KEY` in `app/.env`.
- User asked whether three.js with predefined 3D garment models would work. Answered:
  - Yes, a "3D AR filter" look: free, offline, handles turning and elbows.
  - But every garment needs a rigged 3D model (hours of Blender work each, or generic free models), and it is still not photo-real.
  - Recommended Decart as the main path; offered a one-garment three.js test if wanted.
- User opened `http://192.168.29.26:5173/?mode=3d` on the iPhone and got nothing. Cause: `npm run mirror` (launch.mjs) started its own plain Vite server bound to localhost only, unlike `npm run dev`. Fixed: the launcher now spawns `tools/dev-server.mjs` (Wi-Fi + https redirect) when nothing is listening and stops it on exit. Verified on a spare port: LAN redirect, https page and the coat GLB load; 3D mode runs.
- User confirmed the 3D try-on works on their iPhone over Wi-Fi: `npm run mirror` on the PC, `http://192.168.29.26:5173/?mode=3d` on the phone, using the phone's own camera.

**Lessons**
- Show the user a realistic picture of the end result early. The 2D-overlay ceiling was explained on day 1 as "Option A", but it only landed when they saw it running next to a generative competitor.
- Give parallel helpers disjoint files and freeze shared inputs (cutouts) before others build on them. That worked: no conflicts across 5 helpers.

**Pending**
- Phase 1 exit gate with the real camera (unchanged).
- Phase 2:
  - time one garment by hand in the editor (≤ 10 minutes)
  - prepare the remaining 7 garments (hangers, mannequins, rail and hand to erase; see `docs/phase2-report.md`)
  - optionally replace tee-black-print with a front-view photo
- Carried forward from Phase 0: charger/powered hub; final physical setup.
- About 1.5 GB of unused rembg models (u2net, isnet, birefnet-lite) sit in `app/tools/garment-prep/models/` (git-ignored); they can be deleted.

---

## 2026-11-25 — Session 4: three.js 3D try-on test

**Asked**
- Build a three.js 3D garment try-on as a mode of the mirror app: the jacket stays on the person and follows turning, raised/bent arms, leaning and stepping, live, looking as good as reasonably possible. Models (coat-leather, hoodie) prepared in parallel by another helper.
- Mid-way the user said: forget the images, use 3D models only, no other files. Then: commit and push everything once completed.

**Done**
- 3D mode: `?mode=3d`, `3` toggles, ←/→ switches models; three.js lazy-loaded. Files: `app/src/three/{try-on,rig,pose,hands}.ts`; tracker exposes world landmarks; launcher takes `QUERY=mode=3d`.
- Procedural rig at load: 6 flat bones so each can be stretched along its limb; sleeves found by connectivity (flood from the elbow/cuff anchors that may not cross the armhole), since a hanging sleeve comes within centimetres of the torso. The coat welds into 115 separate pieces, so small parts copy the nearest surface's weights and cords near a sleeve go with it.
- Posing: landmarks lifted to 3D (x, y from the image, depth from world landmarks scaled by comparing shoulder + torso lengths), so an orthographic camera puts every joint exactly on its landmark. Chest from the shoulder line, hips anchored at the hip landmarks, sleeves aimed and stretched to elbow and wrist.
- Occluders: head, jaw (added after a bowed chin showed the collar over it) and neck; a body column built from the garment's innermost layer (an outer-extent version hid the coat's inner vest); arm tubes clear of the shoulder (they poked through on raised arms).
- Hands from the camera image over the garment, keyed to the face's skin chroma. The hand now points away from the elbow: blurred knuckle points once turned it back over the bare forearm, painting skin over the sleeve.
- An offline rig harness (scratchpad, not committed) posed the rig on synthetic poses and rasterised weights and occluders to PNG, which made weight bugs visible without the browser.
- Screenshots on the arms, dance, turn, step and still clips for both models; fps measured with interleaved 2D/3D runs.

**Decisions**
- Scale: seam span 1.3× the shoulder-joint span (1.2 left bare upper arms showing); garments whose hem would end above the hips are scaled up to reach them (≤ 1.15×), because the hoodie's seams sit out on the arm (drop shoulders) and it looked cropped.
- 3D render at 2/3 resolution (1280×720, the camera's own resolution).
- "Sideways" keeps the 3D garment on (it shows the side) and drops the "Face the camera" prompt in 3D mode.
- Read "3D models only, no other files" as: no image-based garments or extra model files. The 2D overlay code stays in place as the default mode; whether 3D becomes the default is the owner's call.

**Problems and fixes**
- 3D cost ~15 ms of blocking time per frame: `texImage2D(video)` for the hand overlay (camera frames are in CPU memory). Now the already-drawn view canvas is the texture source (GPU copy): render call 0.4 ms.
- The machine was shared with the user's own Chrome tabs and the phone stream, so even 2D ran at ~20 fps instead of 28–30; fps compared with interleaved runs.

**Pending**
- Real-camera session with the owner; fps check with nothing else on the GPU.
- Known issues listed in PROGRESS.md (shoulder thinning on raised arms, stretched straps, untextured hoodie, coat license unknown).


---

## 2026-11-27 — Session 5: URL per 3D model

**Asked**
- A URL for the hoodie 3D model; `?mode=3d` always opened on the leather coat. Then: both URLs.

**Done**
- `?model=<id>` picks the starting 3D model (unknown or missing id falls back to the first in `models3d/index.json`). URLs: `/?mode=3d&model=coat-leather` and `/?mode=3d&model=hoodie`.
- Verified with the fake camera (`QUERY='mode=3d&model=hoodie'`): stats report `3d:hoodie` and `3d:coat-leather`.

**Decisions**
- A URL parameter instead of a touch gesture: phones have no arrow keys, and a URL is what the user asked for.

- User asked what Decart's Anywear has that we lack: it works with any garment image and its clothes look real (texture, wrinkles, movement). Answered:
  - Anywear is a generative video model on cloud GPUs. It redraws every frame with the person wearing the garment, so a single reference image is enough and cloth behaviour comes from training data.
  - Our overlay and 3D modes draw geometry over the camera image, with no cloth simulation and no matched lighting. That can't look real on this PC.
  - Our Realistic mode already uses the same Decart model (`lucy-vton-3.6`). It is blocked only on `DECART_API_KEY`: `app/.env` does not exist yet.

- User: Decart is paid, don't use it. Asked them to choose a free path (both: better live 3D + AI snapshot) and what to do with the unused Realistic mode code (remove).
- Removed Realistic mode: `app/src/realistic/`, the token endpoint in `vite.config.ts`, `REALISTIC` config, the `r` key and badge, `camera.mediaStream`, `@decartai/sdk`. Type-check, build, and 2D and 3D runs on the fake camera are OK.
- The dev server on 5173 (pid 45526) stopped while the package was being removed; restarted with `npm run dev`.
- User's new requirement: the owner gives only a garment image. The app says whether it is valid; if it is, it processes the image itself and makes the garment work. First, back up the whole project.
- Backup: `~/Documents/local/virtual-try-on-platform-27Nov2026.zip` (1.8 GB, everything including git history, node_modules and the rembg venv; `zip -T` OK). Named like the owner's other backups (`erp-24Aug2026.zip`).
- Plan: decision 11 + Phase 2b in `docs/project-plan.md`.

**Decisions**
- Decart is rejected for good: CLAUDE.md now says zero cost with no exceptions.
- Validation runs locally: zero-shot CLIP (MIT) via onnxruntime, without torch, so the venv stays small. No garment-landmark model, because DeepFashion2-trained ones are research-only, so anchors come from the outline geometry.

**Pending**
- Phase 2b build. Real-camera sessions are still pending from Sessions 3–4.
