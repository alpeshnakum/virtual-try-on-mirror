# Phase 3 Report — Core Overlay MVP: Half-Sleeve T-Shirts

Status: **in progress** (started 2026-11-25).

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
