# Phase 3 Report — Core Overlay MVP: Half-Sleeve T-Shirts

Status: **in progress** (started 2026-11-25). The overlay works on test clips at 28–30 fps. On 2026-11-25 the user compared it with Decart's Anywear and chose to add a **Realistic mode** on Decart's cloud AI; the overlay stays as the free offline fallback. On 2026-11-27 the owner rejected Decart because it is paid, and Realistic mode was removed.

## Overlay (`app/src/render/`)
- `fit.ts` (`Fitter`):
  - **Torso:** an 8×10 grid maps the garment quad (shoulder seams to hem corners) onto a body quad, extended past the edges so the neckline is included.
  - **Shoulders and hem:** shoulder seams sit `shoulderOut` 0.12 and `shoulderUp` 0.14 shoulder-widths out from the joints. The hem is 0.1 torso-length below the hips, with the garment's own hem/shoulder ratio × 0.9.
  - **Neck:** the neck area is squashed to stay below the mouth.
  - **Sleeves:** 8×8 grids follow the torso near the seam and turn with the shoulder→elbow direction further out; they detach as the arm rises (0.5–1.4 rad).
  - **Layer order:** hood, raised sleeves, torso, collar, lowered sleeves.
  - **Fading:** 250 ms in, 400 ms out, with 1 s of grace during "partial".
- `webgl-renderer.ts`:
  - WebGL2 with premultiplied alpha.
  - Layer textures are cropped to their visible box, with mipmaps.
  - Buffers are preallocated, so there are no per-frame allocations.
  - `readCoverage` re-renders into a small framebuffer for tests.
- **Speed:** 28–30 fps on the arms clip with the garment on or off (UHD 630, headed Chrome).
- **Known limits:**
  - Sleeves trail fast swings by up to ~77 px (One Euro lag).
  - The madras collar's inside back shows under the chin.
  - The black tee's sleeves are thin strips (back-view photo, sleeves hanging).
  - Torsos look boxy on slim people.
  - Small gap at the armpit with a raised arm.
  - Hidden in tooClose/tooFar/sideways.
  - No WebGL context-loss handling.
  - Overall it looks like a flat sticker: it can't create folds, show the garment's sides when turning, or handle crossed arms. That is why Realistic mode was added.

## Test media (fake camera, outside the repo)
All clips are 1280×720, 30 fps MJPEG:
- arms out and across the chest, rooftop (Mixkit #50759)
- dance/lean on a green screen (Mixkit #28289)
- turn, pointing and profile (Mixkit #28292)
- step: an artificial zoom of the dance clip
- still and walk-in/out, from a CC BY-SA 4.0 photo

All reach "tracked" after a 2–5 s model warm-up.

## Exit gate test (`?test=overlay`, `app/src/overlay-test.ts`)

Gate: 3 half-sleeve garments working live, ≥ 20 fps, aligned while raising arms, leaning and stepping.

**Flow.** Click Start, then a 15 s countdown, then the test waits (≤ 60 s) for a garment and a "tracked" body. Each garment gets 7 poses: arms down, arms out to the sides, arms raised above the shoulders, lean left, lean right, step closer, step back. Each pose shows a big prompt and gives 2 s to get into position. After that it measures until 4 s of "tracked" time have been collected. Untracked frames are skipped, as in the Phase 1 still test. A pose that doesn't reach 4 s within 20 s of its prompt is recorded as failed. After the last pose the test sends `ArrowRight` to switch garments. It stops when the garment comes back to one already tested, or when the garment doesn't change within 5 s.

**Per measured frame** (body tracked, the frame shows the garment under test, fresh person mask), at the mask's 160×90:
- **Spill:** the share of garment pixels (renderer coverage > 128) where the person mask is below confidence 0.5 (alpha < 75). This is garment hanging off the body.
- **Torso cover:** the share of person-mask pixels (confidence ≥ 0.5) inside the torso quad that the garment covers. The quad runs from shoulders 11/12 to hips 24/23, using smoothed landmarks scaled from canvas pixels to 160×90. This is the garment not reaching the body.
- **fps:** from `window.__stats` (1 s window), averaged over tracked frames; the minimum is also recorded.
- Posture evidence (not a criterion): shoulder width (shows stepping), torso tilt in degrees (positive means leaning to the wearer's left), and elbow height above the shoulders in torso lengths (about −0.6 with arms down, 0 with arms out, > 0.3 with arms raised). These show the pose was actually held.

Spill is averaged only over frames that show some garment. A frame with no garment counts as 0% torso cover, so a missing garment fails through cover. Those frames are counted as `emptyFrames`, and frames where the fit reports `visible: false` as `hiddenFrames`.

**Criteria** (named constants at the top of `overlay-test.ts`):
| Check | Threshold |
|---|---|
| Garments tested | ≥ 3 |
| fps, average per pose | ≥ 20 |
| Spill, average per pose | ≤ 15% |
| Torso cover, average per pose | ≥ 85% |

A pose passes only when all three thresholds hold and it collected 4 s of tracked time. A garment passes when all 7 poses pass. The overall result passes when at least 3 garments were tested and all of them pass.

**Output.** A table on screen with one row per garment × pose (frames, fps, spill, cover, result), plus `window.__results` (raw numbers per pose, criteria, pass flags, stop reason, final `__stats`) and `window.__done = true`.

**Caveats.**
- While measuring, the mask and the coverage are read back every frame (normally the mask is read every 6th frame). The extra GPU syncs make the measured fps slightly pessimistic.
- At 160×90 one pixel is 12 px of the 1920-wide canvas. A body far from the camera covers few pixels, so edge pixels push spill up. Tune `MAX_SPILL` against real runs before treating a near miss as a fitting bug.
- The quad between the shoulder and hip joints sits inside the real torso, so torso cover ignores the outer chest and waist. Phase 4 silhouette fit will need a wider check.

Checked so far (2026-11-25) only with a stub tracker and renderer in Node, not live: exact fit gives 0% spill and 100% cover; a garment 3× too wide gives 65.5% spill (matches the pixel count); a garment cut off at mid-torso gives 44% cover; no garment, low fps, a single garment, lost tracking, no garment loaded and never tracked all fail with the expected reason. The measuring code costs well under 0.1 ms per frame.
