# 📋 Implementation Progress Tracker

> 🪞 **Project:** Virtual Try-On Mirror (live camera, 2D pose-tracked overlay)
> 📦 **Total Phases:** 12 (Phase 0 – Phase 11, Phase 11 optional), see `docs/project-plan.md`
> 📅 **Last Updated:** 2026-11-27 1:15 PM (owner rejected the paid Decart API: Realistic mode removed; new direction, Phase 2b: the owner gives only a garment image, the app validates it and prepares it automatically; free realism = better 3D mode + AI snapshot. Full project backup: `~/Documents/local/virtual-try-on-platform-27Nov2026.zip`, 1.8 GB). Previously 2026-11-27 (3D mode takes `?model=<id>`, so each 3D model has its own URL; verified with the fake camera). Previously 2026-11-25 (3D try-on test with the coat and hoodie merged; confirmed working on the user's iPhone over Wi-Fi). Previously 2026-11-25 5:55 PM (three.js 3D try-on test built: `?mode=3d` / key `3`, procedural rig on the coat and hoodie models, 19–26 fps on test clips vs 20–21 fps for 2D under the same background load). Previously 2026-11-25 (Realistic mode built on Decart; waiting for the owner's API key for the first real session). Previously 2026-11-25 4:30 PM (Phase 3: WebGL garment overlay working at 28–30 fps on test clips; Phase 3 test wired; direction change to add a Decart-based Realistic mode after the user compared with Anywear). Previously 2026-11-25 1:20 PM (Phase 2: photo pipeline, Garment Editor and the first 3 garments ready; ≤ 10-minute prep still to time by hand. Phase 1 gate still waiting on a real-camera session). Previously 2026-11-24 (Phase 1 built: `app/` with camera auto-reconnect, pose + segmentation, smoothing, framing guidance, debug overlay and a guided gate test; verified on fake-camera clips (jitter 0.1 px, recovery ≤ 317 ms); exit gate with the real camera pending. Garment shortlist of 24 images ready for review). Previously 2026-11-24 (**Phase 0 complete, exit gate passed**: 60-minute USB run 30.1 fps avg with 0 stalls, battery −8%/hour on the PC port; plan updated with the measured pipeline: pose full + selfie segmentation on GPU at 720p, hand tracking only when needed). Previously 2026-11-24 (latency test passed: median 116.7 ms; full benchmark with a person in frame passed: pose full + segmentation GPU 720p at 29.4 fps; test page now has a live camera preview and click-to-start tests; 60-minute USB run in progress). Previously 2026-11-24 (USB stream ran 42.6 min at 29.9 fps with no stalls until the cable was unplugged; PC port holds the phone battery at 20% instead of charging it). Previously 2026-11-24 (Phase 0 in progress: cleanup done, phone camera pipeline verified over Wi-Fi and USB, back camera chosen, Wi-Fi 10-minute stability measured, USB 60-minute stability run started; benchmark with a person in frame and latency test pending. Repository prepared: CLAUDE.md, PROGRESS.md, CLAUDE_HISTORY.md, README, .gitignore)
>
> 📅 **Previously:** 2026-11-23 (requirement received, feasibility answered, direction changed from photo upload to live camera, Option A chosen)

Legend: `[x]` done · `[~]` in progress · `[ ]` not started

---

## 🧭 Planning (2026-11-23 to 2026-11-24)

- [x] Requirement reviewed (photo-upload AI try-on spec)
- [x] Feasibility: no NVIDIA GPU on this PC; user wants a totally free setup
- [x] Photo-based CatVTON attempt started, then stopped (user asked for feasibility first); all of it deleted 2026-11-24
- [x] Direction changed to **live camera** try-on; options compared (2D overlay / 3D garments / live AI video); **Option A (2D pose-tracked overlay)** chosen: `docs/approach.md`
- [x] Phase-wise plan v1, then v2 with the user's decisions: `docs/project-plan.md`
- [x] Decisions: browser app; OPPO phone as webcam over USB; Samsung monitor; 8–10 garments (t-shirts, shirts, hoodies, jackets; half and full sleeve); online images with licenses logged; gestures as main input; back camera

---

## 🖼️ Phase 2b — Image-only garment onboarding 🚧 Started 2026-11-27

Plan: `docs/project-plan.md` (decision 11, Phase 2b)

- [x] Full project backup before the change: `~/Documents/local/virtual-try-on-platform-27Nov2026.zip` (1.8 GB, 13,097 files, `zip -T` OK)
- [ ] Input: `npm run add-garment -- <file or URL>` and an "Add garment" page
- [ ] Validation with plain-word reasons (file, one whole garment, type via CLIP, front view, no person)
- [ ] Automatic anchors and sleeve/hood polygons from the outline, self-check, `status: ready`, added to the catalog
- [ ] Accuracy vs the 3 hand-annotated garments; other 7 catalog garments prepared automatically
- [ ] Uploaded image on a 3D template garment (live 3D)
- [ ] Optional AI snapshot (Phase 11)

## 🔧 Phase 0 — Setup, Camera Pipeline & Feasibility Spike ✅ Complete (2026-11-24)

Report: `docs/phase0-report.md`

- [x] Cleanup of photo-approach leftovers (`web/`, `worker/`, ~5 GB model cache); disk 45 GB free
- [x] Monitor identified: Samsung S22A33x, **22"** 1920×1080 @ 60 Hz (not 36")
- [x] Chrome 149 uses real Intel UHD 630 WebGL2 (ANGLE), not software fallback
- [x] Phone: OPPO F21 Pro (CPH2363), Android 14; camera list read (back main = id 0, 64 MP, 1080p @ 30 fps)
- [x] Pipeline verified: scrcpy 3.3.4 → v4l2loopback `/dev/video0` → Chrome "OPPO Webcam" (Wi-Fi front, USB back)
- [x] Wi-Fi stability, 10 min: avg 29.8 fps, min 26.0, 2 stalls of ~1 s, battery −2%/6 min, max CPU 56 °C, no throttling
- [x] Connection decision: **USB** (steadier frame rate, charges the phone)
- [x] Camera decision: **back main camera, `--camera-id=0`**
- [x] Benchmark spike built (`spike/benchmark/`): 14 configs (pose lite/full/heavy, GPU/CPU, segmentation, hands, 720p/1080p), latency flash test, stability monitor; models and wasm downloaded by `npm install`
- [x] Smoke benchmark (nobody in frame, not representative): camera 27.6 fps; pose full GPU 14.5 fps (63 ms avg); pose + seg + hands 9.7 fps (98 ms)
- [x] Gotchas found and documented in `CLAUDE.md`: stale `/dev/video0` reader blocks scrcpy (monitor fixed to kill its reader); OPPO Camera app evicts the stream; phone must be unlocked when the camera starts
- [x] USB stability: 42.6 min at 29.9 fps avg, 0 stalls, no throttling, until the cable was unplugged (~11:58 AM)
- [x] Test page reworked: live mirrored camera preview, big on-screen steps, each test starts on a button click (`node run.mjs guided <label>`); a first timer-based attempt failed because the user didn't know where to point the phone
- [x] Latency test over USB: median **116.7 ms**, p90 150 ms (20 samples)
- [x] Full benchmark with a person in frame: pose full + seg GPU 720p **29.4 fps**; pose lite GPU 29.6; hands cost 27–36 ms (drops to ~17 fps); multiclass seg too slow (10.6 fps)
- [x] Full 60-min USB run (2026-11-24, 4:08 PM – 5:08 PM): 30.1 fps avg, min 29.4, **0 stalls**; phone moved mid-run with no effect; battery 83% → 75%; battery max 43.6 °C, no throttling
- [x] Exit gate passed: stream stable 1 h over USB ✅ · camera latency < 150 ms ✅ · pose + segmentation ≥ 20 fps at 720p ✅
- [x] Plan updated with the measured pipeline (pose full + selfie seg, GPU, 720p; multiclass dropped; hand tracking gated)
- [ ] Carried forward: charging while streaming. The PC port loses ~8%/hour; use a wall charger or powered hub with data for all-day use
- [ ] Carried forward: final physical setup: phone mount ~1.3 m, front light, no window behind the user

---

## 🦴 Phase 1 — Live Tracking Foundation 🚧 In progress (started 2026-11-24)

Report: `docs/phase1-report.md`

- [x] Project scaffold (`app/`, Vite + TypeScript), config, run scripts (`npm run dev | mirror | gate`)
- [x] Camera module: picks "OPPO Webcam", mirrored view, auto-reconnect that releases `/dev/video0` while waiting
- [x] Pose full + selfie segmentation loop on GPU, one frame per `requestVideoFrameCallback`
- [x] Keypoint smoothing (One Euro filter, allocation-free)
- [x] Tracking states (none / partial / too close / too far / sideways / tracked) with hysteresis and big on-screen guidance
- [x] Debug overlay (`d`): skeleton, raw points, fps, pose/seg ms, state, shoulder width, mask coverage, camera status; `m` mask view
- [x] Guided gate test (`npm run gate`) and measurable gate criteria in the plan
- [x] Smoke check on Chrome's test pattern: camera live 1280×720, 17.5–19.7 fps with nobody in frame
- [x] Code review by a second agent: 2 bugs + 8 risks fixed (gate recovery could read 0 ms, hidden load error, hanging camera open, still-time gaps, goOut timeout, Chrome outliving the launcher)
- [x] Phone test mode (2026-11-25): `npm run phone` opens the app in the phone's own browser with its front/back camera over USB (`adb reverse`); `?camera=front|back`; canvas follows the video's shape (portrait works); guidance text scales to small screens
- [x] Wi-Fi phone test (2026-11-25): `npm run dev` now also serves phones on the Wi-Fi: `http://<PC-IP>:5173` redirects to https on 5174 with a self-signed certificate so an iPhone can use its camera. Browser-tested as PC and as an emulated phone (redirect, secure context, camera live, live reload connected); touch devices default to the front camera; editor saves locked to this PC. Checked from the LAN address: page and 9 MB model load, save rejected (403)
- [x] Fake-camera check with test clips of a person: still clip tracked at 25–29 fps, smoothed jitter 0.1 px/frame (raw 0.4); walk clip recovery 317 / 250 / 283 ms
- [ ] Exit gate with the user: stand still 10 s (≤ 1.5 px/frame avg, ≤ 4 px p95) · walk out/in 3× (recovery < 500 ms) · camera reconnect after restarting the stream

## 👕 Phase 2 — Garment Sourcing & Asset Pipeline 🚧 In progress (started 2026-11-25, alongside the pending Phase 1 gate)

- [x] `garment.json` format + layer templates per type (`app/src/garment.ts`): metadata, license, crop, erase/layer polygons, anchors in cutout pixels, wearer's left/right; required anchors/layers per type; images git-ignored
- [x] Background removal + download script (`npm run garments`): rembg `birefnet-general` (MIT) picked after comparing 4 models on all 10 photos; ~21 s per image on CPU; all 10 cut out (2026-11-25)
- [x] Garment Editor (`/editor.html`): anchors, layer and erase polygons, stick-figure preview with arm slider, undo, save, edit timer
- [x] Code review of editor + pipeline: 9 risks, fixed: same-origin JSON-only atomic save, edits kept during save, stale point moves ignored, coincident-shoulder preview, timer idles after 10 s, `--force` refuses garments with anchors unless `--discard-edits`
- [x] 24 candidate images shortlisted with licenses (`docs/garment-candidates.md`); **user approved the 10 starred on 2026-11-25**. Gaps: striped full-sleeve tee, flat dark polo, check shirt without share-alike, hoodie with sleeves spread
- [x] First 3 half-sleeve garments prepared (status "ready"): tee-white, tee-black-print (photo is a **back view**; hanger erased), shirt-madras (with collar layer)
- [ ] Remaining 7 garments: anchors, sleeve/hood polygons, erase hangers/mannequins (see `docs/phase2-report.md`)
- [~] Exit gate: first 3 garments ready ✅ · ≤ 10 minutes per garment still to be timed by a person in the editor

## ✨ Phase 3 — Core Overlay MVP: Half-Sleeve T-Shirts (Milestone 1) 🚧 In progress (started 2026-11-25 3:05 PM)

- [x] Overlay contract (`app/src/render/types.ts`): Fit, LayerMesh, GarmentRenderer with readCoverage for tests
- [x] Anchor-to-keypoint mapping, torso mesh warp (8×10 grid), half-sleeve warp (8×8 grids attached at the seam, turning with the arm); WebGL2 renderer with cropped layer textures
- [x] Scale/rotation, layer order (raised sleeves behind, lowered in front), fade in/out, garment switching (←/→, `g` hides)
- [x] Motion test clips for the fake camera (arms, dance/lean, turn, step, still, walk; Mixkit free license + one CC BY-SA photo, kept outside the repo) + `shots` / `overlay` launcher modes
- [x] Phase 3 gate test (`?test=overlay`): per garment × pose fps, garment spill off the body, torso coverage; wired into main.ts
- [x] ≥ 20 fps with overlay: 28–30 fps on the arms clip, same as with the garment off (headed Chrome; headless falls back to SwiftShader at ~1 fps)
- [ ] Exit gate (Milestone 1) with a real person: `npm run gate`-style run of `?test=overlay`
- [x] **Direction change (2026-11-25):** the user compared the overlay with Decart's Anywear (live generative AI try-on) and found the overlay "totally low level" (flat sticker look when turning/crossing arms). Decided to add a **Realistic mode** on Decart's Lucy try-on API ($0.02/s), keeping the overlay as the free offline fallback (plan decision 10)
- [x] Realistic mode (Decart), built 2026-11-25:
  - `r` toggles it, or start with `?realistic`.
  - Token endpoint keeps the key server-side.
  - The garment cutout is sent on white with a prompt from `garment.json`.
  - ←/→ switches garment without reconnecting.
  - Streams only while a person is present: pauses after 15 s empty, stops after a 10-minute cap.
  - Privacy and cost badge.
  - Falls back to the overlay on any error.
  - Tested: the no-key path, endpoint security, a bogus key and an invalid token against the real SDK, a mocked full session, and that the key is absent from the production build.
- [x] **Realistic mode removed (2026-11-27):** the owner rejected Decart because it is paid. Code, token endpoint and `@decartai/sdk` deleted; it never ran a real session

## 🧊 3D Try-On Test (three.js) 🚧 In progress (started 2026-11-25 5:10 PM)

Owner's goal: the jacket stays on the body and follows turning, raised/bent arms, leaning and stepping, live. A 3D render (not photo-real), made to look as good as reasonably possible. 3D models only (no image-based garments).

- [x] Model contract (`app/src/three/model-meta.ts`) and two prepared models, coat-leather and hoodie (`npm run models3d`, `app/tools/prepare-model.mjs`; GLBs git-ignored), catalog `public/models3d/index.json`
- [x] 3D mode in the mirror app: `?mode=3d` starts in it, `3` toggles 3D/2D, ←/→ switches models, `?model=<id>` opens on that model (`hoodie`, `coat-leather`; phones have no arrow keys), the model name shows briefly; three.js (0.187.0, MIT) lazy-loaded in its own chunk (642 kB) so 2D mode stays light (main chunk 198 kB)
- [x] Tracker exposes MediaPipe world landmarks (Float32Array 33×3), smoothed with the same One Euro filter (in mm)
- [x] Transparent three.js canvas stacked like the 2D garment canvas (same CSS mirror), drawn in the same video frame callback; orthographic camera in canvas pixels; hemisphere + key light, room environment map, ACES, sRGB; GLB materials kept
- [x] Rig at load time (`app/src/three/rig.ts`): 6 bones (hips, chest, upper arms, forearms) from the anchors; sleeves found by flooding the welded mesh from the elbow/cuff anchors without crossing the armhole; small parts (buttons, cords) take the nearest surface's weights; smooth blends at armhole, elbow and waist. ~80–140 ms per model
- [x] Posing (`app/src/three/pose.ts`): 2D landmarks lifted to 3D with world-landmark depth; chest from the shoulder line, hips anchored on the hip landmarks with a clamped lengthwise stretch; sleeves aimed and stretched to elbow and wrist; turned bodies ("sideways") keep the garment and show its side. Allocation-free
- [x] Occlusion: depth-only head, jaw and neck from face landmarks; body column and arm tubes inside the garment, shaped from its innermost layer; hands redrawn from the camera image over the garment (skin-colour key from the face) unless behind the body
- [x] Fit tuning on the clips: seam span 1.3× shoulder-joint span; garments too short for their width (drop shoulders) scaled up to reach the hips, at most 1.15×
- [x] Performance (still clip, person in frame, headed Chrome, interleaved runs; the user's own Chrome tabs and the phone stream were also running): 2D 20.5–21.0 fps · 3D coat 19.2–19.8 fps; arms clip 2D 20.0–21.3 · 3D coat 17.8–20.3 · 3D hoodie 23.3–25.9. 3D render call 0.4 ms CPU; MediaPipe pose (32–51 ms) dominates
- [x] Fixed: uploading the `<video>` to WebGL cost ~15 ms a frame (camera frames are in CPU memory); the hand overlay now copies the already-drawn view canvas instead
- [ ] Real-camera session with the owner (turning, arms, leaning, stepping) and a ≥ 20 fps check with nothing else using the GPU
- [ ] Known issues: linear-blend skinning thins the shoulder on raised arms; some coat straps stretch between torso and sleeve; the hoodie model is untextured grey; the coat model's license is unknown (Tripo output, owner to confirm); the garment is hidden in "too close"/"too far" like the 2D overlay

## 🎨 Phase 4 — Realism Pass

- [ ] Occlusion, silhouette fit, shading transfer, color matching, edges, neckline, patterns

## 👔 Phase 5 — Full Sleeves & Collared Shirts

- [ ] Two-segment sleeves, cuffs, collar/placket, turning, partial visibility

## 🧥 Phase 6 — Hoodies & Jackets

- [ ] Hood behind head, bulk/thickness, jacket collar/zip, heavy-fabric shading

## 🪞 Phase 7 — Mirror App Experience (Milestone 2)

- [ ] Full-screen UI, carousel, gesture control, snapshot + compare, idle screen, hints, privacy notice

## 🗂️ Phase 8 — Catalog Management

- [ ] Admin screen, fields, editor integration, availability, backup

## 🧪 Phase 9 — Testing & Tuning

- [ ] Test matrix, tuning, performance, 8-hour run, failure handling

## 📦 Phase 10 — Packaging & Deployment (Milestone 3)

- [ ] Offline build, one-click start (camera bridge + server + kiosk), watchdog, guides
- [ ] Start-up must: check `fuser /dev/video0`, close OPPO Camera app, wake/unlock phone (method TBD, no stored PIN)

## 🤖 Phase 11 — Optional: Realistic AI Snapshot

- [ ] CatVTON worker (non-commercial license), "Make it realistic" on snapshots
