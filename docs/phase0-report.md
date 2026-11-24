# Phase 0 Report — Setup, Camera Pipeline & Feasibility Spike

Status: **in progress**. Latency test and full benchmark with a person in frame passed on 2026-11-24. The 60-minute USB stability run is the last exit gate item.

## Results so far

### Cleanup ✅
- Photo-approach leftovers deleted: `web/`, `worker/` (venv, CatVTON code, draft server), CatVTON / SD-inpainting / VAE model cache (~5 GB). Nothing kept.
- Disk: 45 GB free (80% used, was 88%).

### Hardware ✅
| Item | Finding |
|---|---|
| Monitor | Samsung **S22A33x**: **22"**, 1920×1080 @ 60 Hz (not 36") |
| PC GPU in Chrome | ANGLE · Intel UHD 630 (CML GT2), real hardware WebGL2, not software fallback |
| Chrome | 149.0.7827.114 |
| Phone | OPPO F21 Pro (CPH2363), Android 14 |

### Phone cameras (scrcpy `--list-cameras`)
| ID | Facing | Sensor | 1080p | Use |
|---|---|---|---|---|
| **0** | back | 4624×3468 (64 MP main) | ✅ 30 fps | **Chosen** |
| 1 | front | 3280×2464 | ✅ 30 fps | — |
| 2, 3 | back | 1600×1200 (2 MP macro/depth) | ❌ 720p only | — |
| 4 | back | 4624×3468 (logical) | ✅ | — |

### Camera pipeline ✅
Phone → scrcpy 3.3.4 → v4l2loopback `/dev/video0` (exclusive_caps=Y) → Chrome `getUserMedia` ("OPPO Webcam"). Verified working over Wi-Fi (front) and USB (back).

Working command (USB, back main camera):
```bash
scrcpy -s <usb-serial> --video-source=camera --camera-id=0 --camera-size=1920x1080 \
  --camera-fps=30 --no-audio --v4l2-sink=/dev/video0 --no-playback
```

### Connection: Wi-Fi vs USB
| Metric | Wi-Fi (10 min, front cam) | USB (back cam, 42.6 min until cable unplugged) |
|---|---|---|
| Avg fps | 29.8 | 29.9 |
| Min fps (30 s window) | 26.0 | 29.4 while connected (18.7 only in the window the cable was pulled) |
| Stalls > 1 s | 2 (≈1.0 s each) | 0 while connected |
| Battery | −2% / 6 min unplugged (≈20%/hour) | Held at 20% while plugged into the PC: the PC port only matches the phone's use, it doesn't charge it up |
| Battery temp | 36 °C | 39.2 °C max |
| Max CPU temp | 56 °C, no throttling | 54.6 °C, no throttling |

USB is clearly steadier. The planned 60 minutes ended at 42.6 because the cable was unplugged (`adb` lost the device). Re-run for a full hour once the phone is mounted, ideally on a port or charger that actually charges it.

**Decision: USB** (user confirmed it gives a steadier frame rate; it also charges the phone).

### Benchmark smoke test (no person in frame, not representative)
| Config | Proc fps | Frame ms avg / p95 |
|---|---|---|
| Camera only 1080p | 27.6 | — |
| Pose full, GPU, 720p | 14.5 | 63 / 123 |
| Pose full + segmentation + hands, GPU, 720p | 9.7 | 98 / 172 |

With nobody in view, the pose detector re-runs on every frame. With a tracked person it skips detection, so it should be faster. The real numbers need the full benchmark with a person standing in frame.

### Camera latency, USB back camera (2026-11-24) ✅
Back camera pointed at the monitor; the page flips the screen black/white and times how long until the camera frame changes (screen → camera → scrcpy → v4l2loopback → Chrome frame callback). 20 samples, contrast 255.

| Median | p90 | Min | Max |
|---|---|---|---|
| **116.7 ms** | 150 ms | 83.3 ms | 166.7 ms |

Gate < 150 ms: **pass** (median). Adding ~20 ms tracking and one 60 Hz display frame puts end-to-end at roughly 155 ms, inside the 200 ms budget.

### Full benchmark, person in frame (2026-11-24) ✅
Person standing 1.5–2 m away, phone landscape at chest height. 10 s measured per config after 2.5 s warmup. Camera delivered 30 fps in every config. Raw data: `spike/benchmark/results/phase0-person.json`.

| Config | Proc fps | Pose found | Frame ms avg / p95 | Pose / Seg / Hands ms |
|---|---|---|---|---|
| Pose lite, GPU, 720p | 29.6 | 100% | 17.7 / 20.1 | 17.7 / – / – |
| Pose full, GPU, 720p | 23.7 | 100% | 22.2 / 24.9 | 22.2 / – / – |
| Pose heavy, GPU, 720p | 16.1 | 100% | 55.6 / 61.1 | 55.6 / – / – |
| Pose lite, CPU, 720p | 25.7 | 100% | 37.3 / 39.5 | 37.3 / – / – |
| Pose full, CPU, 720p | 17.0 | 100% | 52.6 / 55.1 | 52.6 / – / – |
| Pose lite + seg, GPU, 720p | 27.6 | 100% | 17.8 / 20.7 | 16.9 / 1.0 / – |
| **Pose full + seg, GPU, 720p** | **29.4** | 98.6% | 20.6 / 25.0 | 19.6 / 1.0 / – |
| Pose full + multiclass seg, GPU, 720p | 10.6 | 100% | 91.2 / 95.3 | 89.7 / 1.4 / – |
| Pose lite + seg + hands, GPU, 720p | 17.7 | 100% | 51.3 / 62.9 | 14.3 / 0.9 / 36.0 |
| Pose full + seg + hands, GPU, 720p | 17.2 | 97.7% | 52.0 / 62.7 | 19.3 / 1.0 / 31.7 |
| Pose full + seg + hands, GPU, 1080p | 20.2 | 100% | 45.9 / 62.6 | 18.2 / 1.0 / 26.8 |
| Pose full + seg + hands, CPU, 720p | 6.6 | 100% | 148.1 / 182.1 | 53.0 / 20.6 / 74.5 |

Gate pose + segmentation ≥ 20 fps at 720p: **pass** (29.4 fps, full model on GPU).

Findings:
- **Pipeline for Phase 1:** pose full + selfie segmentation on GPU at 720p (~21 ms per frame, ~29 fps). Pose lite + seg (27.6 fps) is the fallback if the overlay adds too much.
- **Hand tracking is the expensive part** (27–36 ms) and drops everything to ~17–20 fps. Don't run it every frame: run it only when a wrist from the pose is raised above the shoulder, or every 2nd–3rd frame, or do simple gestures (raise hand, swipe) from the pose wrist points alone. Decide in Phase 7.
- **Multiclass segmentation is unusable** here (10.6 fps; it slows the pose model too). Use the plain selfie segmenter.
- The CPU path works as an emergency fallback (pose lite CPU 25.7 fps) but not for pose + seg + hands (6.6 fps).

### Test page
`node run.mjs guided <label>` opens the page full screen with a live mirrored camera preview and big on-screen instructions. Each test starts only when its button is clicked (10 s countdown for latency, 20 s for the benchmark), and the results are saved when both are done. A latency run where the camera did not see the screen is rejected and can be repeated.

## Issues found & fixes
1. **A stale `/dev/video0` reader blocks scrcpy restarts.** A leftover ffmpeg reader made new scrcpy sessions hang at "Using camera '0'". The monitor script now kills its reader on exit. Production start script (Phase 10) must check `fuser /dev/video0` before starting.
2. **The phone's Camera app steals the camera.** Opening OPPO Camera evicts scrcpy ("Camera disconnected" → crash). Rule: keep the Camera app closed while the mirror runs. The Phase 10 watchdog must restart the stream after eviction.
3. **The phone must be unlocked when the camera starts.** Once streaming, the stream keeps running with the screen off. Phase 10 start-up must wake and unlock the phone first; the method is to be decided (no PIN stored in files).
4. **Lighting at the desk is backlit** (window behind the user): poor for tracking. The final setup needs front lighting.

## Pending (needs user)
- [x] Full benchmark with a person in frame: pose full + seg GPU 720p 29.4 fps.
- [x] Latency test over USB: median 116.7 ms, p90 150 ms.
- [x] USB stability: 42.6 min at 29.9 fps avg, no stalls, until the cable was unplugged.
- [~] Full 60-min USB run with the phone in place (started 2026-11-24 16:08, battery 83%).
- [ ] Charging: test a USB 3 port, a powered hub, or a charger with data pass-through so the phone charges while streaming.
- [ ] Exit gate check: stream stable 1 h over USB (running), latency < 150 ms ✅, pose + segmentation ≥ 20 fps at 720p ✅.

## Files
- `spike/benchmark/`: benchmark page (`src/main.ts`), runner (`run.mjs`), stability monitor (`monitor.py`), results in `results/`.
- MediaPipe models stored locally in `spike/benchmark/public/models/` (offline).
