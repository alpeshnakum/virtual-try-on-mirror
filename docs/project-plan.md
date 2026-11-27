# Project Plan — Live Camera Virtual Try-On Mirror

Version 2.0 · Updated 2026-11-24 · Approach: Option A (2D pose-tracked overlay), browser app. Technical background: `docs/approach.md`. Progress: `PROGRESS.md`.

---

## 1. Goal

A "magic mirror" running on this PC. The Oppo phone acts as the camera and the Samsung monitor shows the mirror. A person stands in front of it, picks a garment, and sees it on their body live, following their movements.

## 2. Scope

**In scope (launch)**
- Live mirrored camera view, full screen on the Samsung monitor.
- Real-time body tracking and garment overlay.
- Garment types:
  - T-shirts: half sleeve and full sleeve
  - Shirts (collared, buttoned): half sleeve and full sleeve
  - Hoodies
  - Jackets (closed/zipped front)
- 8–10 garments at launch, with varied designs (solid, stripes, checks, prints, logos).
- Touch-free control by hand gestures, with keyboard/mouse fallback.
- Snapshot of the current look, stored locally only.
- Admin screen and garment editor for adding garments.
- Fully offline at runtime, zero cost.

**Out of scope (for now)**
- Pants, shorts, dresses.
- Open (unzipped) jackets showing the user's own shirt underneath: stretch goal.
- True size/fit recommendation, cloth physics, multiple people at once.
- Online shop, accounts, payments.

## 3. Decisions (resolved)

| # | Topic | Decision |
|---|---|---|
| 1 | App type | **Browser app**: TypeScript + Vite, running in Chrome kiosk mode (Wayland session) |
| 2 | Camera | **Oppo phone (CPH2363) as webcam** via scrcpy 3.3.4 camera mirroring → v4l2loopback `/dev/video0` (exclusive_caps on, so Chrome sees it) → browser `getUserMedia` |
| 2a | Camera connection | **USB for daily use** (lower latency, steady stream, keeps the phone charged). Wireless debugging for setup and testing only |
| 2b | Camera settings | Back main camera (`--camera-id=0`, 64 MP), 1920×1080 @ 30 fps capture, processed at ~720p for tracking |
| 3 | Display | Samsung S22A33x, 22", 1920×1080 @ 60 Hz, landscape (verified in Phase 0). The layout scales to any size |
| 4 | Garment count | 8–10 at launch (catalog list in section 6) |
| 5 | Garment images | No product photos exist yet, so images are sourced online (rules in section 7) |
| 6 | Sleeve order | Half sleeve first (MVP), then full sleeve, collars, hoodies, jackets |
| 7 | Input method | **Hand gestures are core.** The user stands ~2 m away and can't reach a mouse. Hover-to-select "air buttons" + swipe, with wireless keyboard/mouse fallback |
| 8 | Snapshots | Saved locally only; auto-deleted when the session resets (person gone for 30 s) or after 1 hour at most |
| 10 | Realism | **Revoked 2026-11-27:** the owner rejected the paid Decart API; Realistic mode and its code were removed. Free paths chosen instead: a better live 3D mode plus an optional AI photo snapshot (decision 11). Original decision, 2026-11-25: after comparing with Decart's Anywear: the flat 2D overlay can never look like real clothing when the person turns, crosses arms or moves fast. Add a **Realistic mode** using Decart's cloud **Lucy virtual try-on** (live generative AI video, `@decartai/sdk`, MIT). Cost: **$0.02 per second** at 720p (≈ $1.20/min, ≈ $72/hour of streaming); new accounts get free test credits. Needs internet and sends camera video to Decart. The free offline 2D overlay stays as the fallback. Cost control: stream only while a person is in frame |
| 11 | Image-only garments, free realism | **Decided 2026-11-27.** The owner supplies only a garment image. The app says whether it is valid and why, and if it is, prepares the garment automatically with no hand editing (Phase 2b). Free paths only: a better live 3D mode that wears the uploaded image, plus an optional photo-real AI snapshot (not live). Photo-real live video needs a paid cloud service or a large GPU, so it is out of scope |
| 9 | Leftover files from the photo approach | All deleted on 2026-11-24 (code and ~5 GB of model cache). Phase 11 rebuilds a worker from scratch if needed |

## 4. Technology

| Layer | Choice |
|---|---|
| Camera bridge | scrcpy (`--video-source=camera --v4l2-sink=/dev/video0 --no-playback`) + v4l2loopback |
| App | TypeScript + Vite, Chrome kiosk |
| Body tracking | MediaPipe Tasks Vision: Pose Landmarker **full, GPU, 720p** (Phase 0: 29.4 fps with segmentation; lite is the fallback) |
| Person mask | MediaPipe Image Segmenter, **selfie** model, for occlusion and body width. Multiclass (hair/face) measured 10.6 fps in Phase 0, so it is dropped |
| Hand control | MediaPipe Hand Landmarker / Gesture Recognizer, **not every frame** (27–36 ms per frame in Phase 0): only while a wrist is raised, or every 2nd–3rd frame, or simple gestures from pose wrist points |
| Rendering | WebGL 2D mesh warping (PixiJS mesh or raw WebGL) |
| Garment prep | rembg (Python, MIT, offline) + in-app Garment Editor |
| Storage | Local folders + JSON manifest (no database) |

## 5. Physical setup

```
   [Samsung monitor, landscape]
        [Oppo phone on tripod, centered above/below screen, ~1.3 m high, landscape]

                    ↕ 1.5 – 2.5 m

              [ User stands here ]  ← floor marker
   Light source in front of user (behind/next to monitor), plain wall behind user
```

- Frame from the top of the head to mid-thigh for upper-body garments.
- Phone: plugged in via USB, battery optimization off, stays awake during sessions.

## 6. Launch catalog (target mix)

The images must cover a range of designs to prove the overlay handles them.

| # | Type | Sleeve | Design to test |
|---|---|---|---|
| 1 | T-shirt | Half | Solid light color (white/grey) |
| 2 | T-shirt | Half | Large front graphic / text print |
| 3 | T-shirt | Full | Horizontal stripes |
| 4 | Polo / shirt | Half | Solid dark color with collar |
| 5 | Shirt | Half | Check / plaid pattern |
| 6 | Shirt | Full | Formal solid or vertical stripes, buttoned |
| 7 | Hoodie | Full | Solid color with hood + front pocket |
| 8 | Hoodie | Full | Printed / logo design |
| 9 | Jacket | Full | Denim jacket, closed |
| 10 | Jacket | Full | Bomber / zip jacket, closed |

## 7. Garment image sourcing rules

**Image requirements** (needed for good warping)
- Front view, whole garment visible, centered and symmetric.
- **Sleeves spread out flat**, not folded behind or crossed.
- Flat-lay or "ghost mannequin". No person wearing it.
- Plain white/light background, even lighting, no heavy shadows.
- At least 1000 px on the long side.
- Hoodie: hood visible above the collar. Jacket: zipped/buttoned closed.

**Licensing**
- Prefer freely licensed sources: Google Images with the **"Usage rights: Creative Commons licenses"** filter, Pexels, Unsplash, Wikimedia Commons.
- Record the source URL and license for every image in its `garment.json`.
- Unlicensed Google images may be used only for **private local testing**. Replace them with your own product photos before any public or commercial use.

**Process:** I shortlist ~20 candidate images that meet the rules, you approve 8–10, then they go through the Garment Editor.

---

## 8. Phases

Durations are rough working-day estimates. Every phase ends at an exit gate that must pass before the next one starts.

### Phase 0 — Setup, camera pipeline & feasibility spike · ~2 days

1. Cleanup of leftover photo-approach files (decision 9).
2. Camera pipeline:
   - scrcpy camera → `/dev/video0` → Chrome
   - confirm Android version supports camera mirroring (Android 12+)
   - choose back camera, 1080p, 30 fps, orientation
3. Measure camera latency and stability: USB vs wireless.
4. Check phone behavior: overheating, battery, screen-off/lock during a 1-hour stream, autofocus/exposure hunting.
5. Throwaway benchmark page: Pose Landmarker + Image Segmenter + Hand Landmarker with an fps counter.
6. Measure fps at 720p/1080p, GPU (WebGL) vs CPU delegate, lite vs full models.
7. Physical setup test: phone height, distance, lighting, framing.
8. Confirm the monitor model and size.

**Exit gate:** camera stream stable for 1 hour over USB; camera latency < 150 ms; pose + segmentation **≥ 20 fps** at 720p. Fallbacks: lite model, lower resolution, segmentation every 2nd frame.

### Phase 1 — Live tracking foundation · ~3–4 days

1. Project scaffold (Vite + TypeScript), config, run scripts.
2. Camera module: pick `/dev/video0`, mirror view, auto-reconnect when scrcpy restarts.
3. Tracking pipeline: pose + segmentation loop, frame scheduling.
4. Keypoint smoothing (One Euro filter).
5. Tracking states: no person / too close / too far / tracked.
6. Guidance messages: "step back", "face the camera", "move into the frame".
7. Debug overlay: skeleton, fps, confidence, latency.

**Exit gate:** keypoints stable when standing still; tracking recovers < 0.5 s after re-entering frame.
Measured with `npm run gate` (set 2026-11-24): over 10 s standing still, the smoothed shoulder, elbow and hip points move ≤ 1.5 px per frame on average and ≤ 4 px at p95 (1920×1080 display pixels). Recovery = time from the body being back in frame (person mask ≥ 80% of its standing-still size) to the "tracked" state, worst of 3 walk-out/walk-in rounds < 500 ms.

### Phase 2 — Garment sourcing & asset pipeline · ~4–5 days

1. Garment format: `garment.json` (id, name, type, sleeve, color, source URL, license, anchors) plus PNG layers.
2. Layer templates per type:

   | Type | Layers |
   |---|---|
   | T-shirt half/full | torso, left sleeve, right sleeve |
   | Shirt | + collar, button placket line |
   | Hoodie | + hood (drawn behind head), pocket area stays in torso |
   | Jacket | + collar/lapel, thickness margin (sits slightly outside body outline) |

3. Background removal with rembg.
4. **Garment Editor** in the app:
   - load cut-out PNG
   - split layers
   - place anchors: neck center, left/right neck, left/right shoulder seam, left/right armpit, elbow points (full sleeve), left/right cuff/sleeve end, left/right hem corner, hood top (hoodie)
   - live preview on a test skeleton
5. Source images per section 7: shortlist ~20 → user approves 8–10.
6. Prepare the first 3 garments (half-sleeve types) for Phase 3.

**Exit gate:** a garment can be prepared in ≤ 10 minutes; first 3 garments ready.

### Phase 2b — Image-only garment onboarding · decided 2026-11-27

The owner gives an image and nothing else. Everything runs locally on the CPU with free, commercial-friendly models.

1. **Input:** `npm run add-garment -- <file or URL>`, or an "Add garment" page (drop an image; dev server only, this PC only).
2. **Validation.** The result is valid or invalid, with the reasons in plain words:
   - file: JPEG/PNG/WebP, shorter side ≥ 600 px, not blurry
   - background removal finds one whole garment, not cut off at the image edge
   - type is in scope (t-shirt, shirt, hoodie, jacket), using zero-shot CLIP (MIT) on the CPU
   - front view; laid flat, ghost mannequin or on a hanger; no person wearing it
3. **Automatic preparation:** cutout (rembg BiRefNet, existing) → anchors and sleeve/hood polygons found from the garment's outline → `garment.json` with status `ready` → added to the catalog. The result checks itself (symmetry, order of points) and is rejected rather than shown broken.
4. **Accuracy check:** automatic anchors compared with the hand-placed ones on the 3 ready garments; then the other 7 catalog garments prepared automatically.
5. **Later stages:** the uploaded image on a 3D template garment per type, so it turns and moves with the body (live 3D); then the optional AI snapshot (Phase 11).

**Exit gate:** a valid product photo becomes a wearable garment with no hand editing, in ≤ 2 minutes; invalid images are rejected with a reason; automatic anchors are within 5% of the shoulder width of the hand-placed ones.

### Phase 3 — Core overlay MVP: half-sleeve t-shirts · ~5–7 days

1. Map garment anchors to body keypoints (shoulder width, torso length, hip width).
2. Torso warp: deformable mesh driven by shoulders, mid-torso, hips.
3. Half-sleeve warp along the upper arm, pivoting at the shoulder.
4. Scale/rotation for leaning, tilting, stepping closer or farther.
5. Layer order (sleeves behind/in front of torso by arm position).
6. Basic garment switching (keyboard for now).
7. Performance pass with overlay on.

**Exit gate (Milestone 1):** 3 half-sleeve garments working live, ≥ 20 fps, aligned while raising arms, leaning and stepping.

### Phase 4 — Realism pass · ~5–7 days

1. Occlusion: hands and forearms in front of the garment, using the person mask.
2. Silhouette fit: chest/waist width from the person mask so the garment hugs the real outline.
3. Shading transfer: light and folds from the user's real clothing applied to the garment.
4. Color matching to camera lighting and white balance.
5. Feathered, anti-aliased edges; slight coverage expansion to hide the user's own shirt.
6. Neckline: neck and skin visible correctly at the collar.
7. Pattern check: stripes, checks and prints deform smoothly without tearing.

**Exit gate:** believable from the front on 3+ testers, including patterned garments.

### Phase 5 — Full sleeves & collared shirts · ~4–5 days

1. Two-segment sleeves (shoulder → elbow → wrist) with an elbow bend.
2. Cuffs follow the wrists; clipped when hands leave the frame.
3. Collar layer; button placket aligned to the body center line.
4. Turning: estimate body rotation; compress the garment up to ~30–45°, show a "face the camera" hint beyond that.
5. Partial visibility: one arm out of frame or behind the back.

**Exit gate:** full-sleeve t-shirt and both shirts working with bent elbows, ≥ 20 fps.

### Phase 6 — Hoodies & jackets · ~5–6 days

1. Hood layer rendered **behind the head** using hair/face from the segmentation mask.
2. Bulk/thickness: hoodies and jackets sit slightly outside the body outline; shoulders broadened.
3. Jacket collar/lapels and zip line aligned to the center line.
4. Heavier fabric shading profile (fewer fine folds).
5. Stretch goal: open jacket with the user's real shirt visible in the middle.

**Exit gate:** 2 hoodies + 2 jackets working live; hood correctly behind the head.

### Phase 7 — Mirror app experience · ~5–6 days

1. Full-screen mirror UI for 1920×1080 landscape: clean, fashion-store style, large text readable from 2 m.
2. Garment carousel on the screen edge: thumbnail, name, color; filter by type (T-shirts / Shirts / Hoodies / Jackets).
3. **Gesture control:**
   - hover a hand over an on-screen button for ~1 s to select
   - swipe left/right to change garment
   - open palm for the menu
   - wireless keyboard/mouse fallback
   - keep ≥ 20 fps: hand tracking costs 27–36 ms, so run it only when needed (see §4)
4. Snapshot: countdown → local save → on-screen preview; compare last two snapshots side by side.
5. Idle/attract screen when nobody is present; auto-reset after 30 s empty (clears snapshots).
6. First-use hints: where to stand, how to use gestures.
7. Privacy notice on screen; "delete my snapshots" button.

**Exit gate (Milestone 2):** a first-time user, with no instructions and no mouse, can try 3 garments and take a snapshot.

### Phase 8 — Catalog management · ~2–3 days

1. Admin screen (local-only, password): list, add, edit, remove garments.
2. Fields: name, type, sleeve, color, description, price (optional), available yes/no, source, license.
3. Opens the Garment Editor for new or replaced images.
4. Unavailable garments hidden from the mirror.
5. Catalog backup/export.

**Exit gate:** a non-developer adds a new garment end-to-end.

### Phase 9 — Testing & tuning · ~4–5 days

1. Test matrix:
   - people: body types, heights, skin tones, hair (long hair over the hood), glasses
   - what testers wear underneath
   - distances
   - lighting levels and time of day
   - all 10 garments
2. Tune smoothing, fit, shading and gesture sensitivity.
3. Performance: ≥ 20 fps (target 30), end-to-end latency < 200 ms including the phone camera.
4. 8-hour run: memory, fps drift, phone temperature, scrcpy/USB reconnects.
5. Failure handling: phone disconnected, scrcpy crash, camera permission, corrupt garment file.

**Exit gate:** no critical bugs; 8-hour run with no crash or fps degradation.

### Phase 10 — Packaging & deployment · ~2–3 days

1. Production build with all MediaPipe models and assets bundled locally (offline).
2. One-click start: launches scrcpy camera bridge → local server → Chrome kiosk on the Samsung monitor.
3. Watchdog: restart scrcpy if the phone stream drops; app reconnects automatically.
4. Optional auto-start on login.
5. Guides: physical setup (phone mount, lighting, floor marker), staff guide (adding garments, troubleshooting).
6. README, version tag.

**Exit gate (Milestone 3):** fresh start from the guide works without developer help.

### Phase 11 — Optional: realistic AI snapshot · ~5–7 days

1. Self-hosted CatVTON worker. Minutes per image on this CPU, seconds on a free Colab/Kaggle GPU.
2. "Make it realistic" button on a snapshot → background job → result shown when ready.
3. CatVTON weights are non-commercial (CC BY-NC-SA).

---

## 9. Timeline summary

| Phase | Name | Est. days | Cumulative |
|---|---|---|---|
| 0 | Setup, camera pipeline & spike | 2 | 2 |
| 1 | Live tracking foundation | 3–4 | 6 |
| 2 | Garment sourcing & asset pipeline | 4–5 | 11 |
| 3 | MVP: half-sleeve t-shirts | 5–7 | 18 |
| 4 | Realism pass | 5–7 | 25 |
| 5 | Full sleeves & collared shirts | 4–5 | 30 |
| 6 | Hoodies & jackets | 5–6 | 36 |
| 7 | Mirror app experience | 5–6 | 42 |
| 8 | Catalog management | 2–3 | 45 |
| 9 | Testing & tuning | 4–5 | 50 |
| 10 | Packaging & deployment | 2–3 | 53 |
| 11 | Optional realistic AI snapshot | 5–7 | 60 |

**Milestones**
- **M1, end of Phase 3 (~3.5 weeks):** first live half-sleeve t-shirt demo.
- **M2, end of Phase 7 (~8.5 weeks):** all garment types plus full mirror experience.
- **M3, end of Phase 10 (~10.5 weeks):** production-ready, one-click start.

## 10. Risks & mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Phone camera latency/drops (wireless) | Laggy or frozen mirror | USB connection; scrcpy watchdog; lower bitrate |
| Phone overheats or sleeps in long sessions | Stream stops | Keep charging, battery optimization off, ventilation, test in Phase 0 |
| Phone autofocus/exposure hunting | Flicker, tracking noise | Lock focus/exposure if possible; steady front lighting |
| fps too low on Intel UHD 630 | Laggy overlay | Lite models, 720p processing, segmentation every 2nd frame |
| Online images unsuitable (folded sleeves, models wearing them) | Bad warps | Strict image rules (section 7), shortlist + approval |
| Image copyright | Legal risk if shown publicly | Prefer CC/free licenses, log licenses, replace with own photos before public use |
| Overlay looks like a sticker | Poor realism | Phase 4 shading, silhouette fit, occlusion |
| Hood/jacket bulk looks wrong | Unrealistic | Dedicated layers and thickness margin (Phase 6) |
| Gestures misfire | Frustration | Hover-dwell selection, cooldowns, keyboard fallback |
| User's own baggy clothing shows | Breaks illusion | Coverage expansion; "fitted top works best" hint |

## 11. Success criteria

- ≥ 20 fps (target 30) with full overlay; end-to-end latency < 200 ms including the phone camera.
- All 4 garment types (t-shirt, shirt, hoodie, jacket), in half and full sleeve where applicable, track shoulders, arms and torso during normal movement.
- Patterned designs (stripes, checks, prints) deform without tearing.
- Fully hands-free use from 2 m by gestures.
- New garment added in ≤ 10 minutes by a non-developer.
- 8+ hour stable run; fully offline; nothing stored without the user taking a snapshot.
- Total software cost: zero.
