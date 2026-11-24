# Live Camera Virtual Try-On — Option A (2D Pose-Tracked Overlay)

Decided: 2026-11-23. Phase-wise plan: `docs/project-plan.md`. Progress: `PROGRESS.md`.

## Goal

A webcam connected to this PC acts as a live "magic mirror". The person stands in front of the camera, picks a t-shirt or shirt, and sees it on themselves in real time on screen.

## Constraints

- Totally free: no paid APIs, no subscriptions.
- Runs on this PC: Intel i5-10400, Intel UHD 630 (no NVIDIA GPU), 14 GB RAM.
- Fully local/offline: camera frames never leave the machine.
- Garments in scope: t-shirts and shirts (upper body).

## Why Option A

| Approach | Realism | Real-time on this PC | Free |
|---|---|---|---|
| **A. 2D pose-tracked overlay** | Medium, convincing front-on | Yes (~20–30 fps expected, not yet measured) | Yes |
| B. 3D garment models | Medium, CG look | Yes | Tools free, but each shirt needs hours of 3D modelling |
| C. Live AI video try-on | High | No. Only hosted paid services (e.g. Decart Lucy VTON ~$0.02/sec) | No |

Option A is the only one that is free, real-time on this hardware, and built from ordinary product photos.

## How it works

1. **Capture**: read webcam frames (720p/1080p).
2. **Body tracking**: MediaPipe Pose Landmarker gives 33 keypoints per frame (shoulders, elbows, wrists, hips), on CPU.
3. **Smoothing**: temporal filter (e.g. One Euro filter) on keypoints to remove jitter.
4. **Garment warp**: the shirt image is split into torso, left sleeve, right sleeve.
   - Torso: warped from garment anchor points (collar, shoulders, hem corners) to body keypoints, using a perspective or thin-plate-spline warp.
   - Sleeves: each warped along the upper-arm segment (shoulder → elbow), rotating with the arm.
5. **Occlusion**: MediaPipe segmentation (person mask) so arms crossing the chest are drawn in front of the shirt.
6. **Shading**: transfer lighting from the person's real shirt region onto the overlay (multiply by local luminance) so it doesn't look flat.
7. **Compositing + display**: full-screen mirrored view with on-screen shirt thumbnails for selection.

## What's needed

### Hardware
- USB webcam, 1080p preferred.
- Even front lighting; plain background helps.
- User stands ~1.5–2 m from the camera with upper body in frame.
- This PC is sufficient. No GPU or internet needed at runtime.

### Software (all free)
- MediaPipe: pose landmarks + person segmentation.
- OpenCV and NumPy for warping, compositing and display. Alternative: browser app (getUserMedia + WebGL/Three.js).
- rembg (or similar) to remove garment photo backgrounds during asset prep.
- Python or JavaScript, to be decided.

### Per-garment assets (one-time per shirt)
1. Front photo of the garment, flat-lay or ghost-mannequin, plain background.
2. Background removed, giving a transparent PNG.
3. Split into torso, left sleeve and right sleeve. Can be semi-automatic.
4. 6–8 anchor points marked once: collar center, left/right shoulder seams, left/right sleeve ends, left/right hem corners.
5. Metadata: name, type (t-shirt/shirt), color.

A small tool for marking anchors and splitting parts will be needed.

### What the user should wear
A fitted, plain t-shirt. Bulky or loose clothing pokes out from under the overlay.

## Known limitations
- Best facing the camera. Turning more than ~45° to the side looks wrong (no back/side view of the garment).
- No real cloth physics (folds, swing). Shading is approximated.
- Fit is visual only: the garment scales to shoulder width, not true sizing.
- Regular t-shirts and shirts work best. Open shirts, jackets and loose garments are much harder.

## Optional later upgrade
A "Capture" button freezes a frame and renders a realistic AI version with CatVTON (open model, non-commercial license). It takes minutes on this CPU, or seconds on a free Colab/Kaggle GPU. The live mirror stays Option A.

## Open questions for next session
1. Desktop app (Python + OpenCV window) or browser page? Desktop is simpler and faster to build; browser is easier to share and style.
2. Which webcam model and resolution?
3. Display: normal monitor, or a large vertical screen (kiosk/mirror setup)?
4. How many shirts initially, and do product photos already exist?
5. Long sleeves needed (two-segment sleeve: shoulder → elbow → wrist), or short sleeves first?
6. Extra features: screenshot/save, side-by-side compare, auto-cycle shirts with a hand gesture?

## Earlier photo-based attempt
A first attempt at photo-upload try-on (CatVTON worker + Next.js app) was stopped on 2026-11-23 when the direction changed to live camera. All of its code and model downloads were deleted on 2026-11-24.
