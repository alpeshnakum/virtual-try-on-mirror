# Phase 0 Report — Setup, Camera Pipeline & Feasibility Spike

Status: **in progress** (paused 2026-11-24; benchmark and latency tests need the user in front of the camera).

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

## Issues found & fixes
1. **A stale `/dev/video0` reader blocks scrcpy restarts.** A leftover ffmpeg reader made new scrcpy sessions hang at "Using camera '0'". The monitor script now kills its reader on exit. Production start script (Phase 10) must check `fuser /dev/video0` before starting.
2. **The phone's Camera app steals the camera.** Opening OPPO Camera evicts scrcpy ("Camera disconnected" → crash). Rule: keep the Camera app closed while the mirror runs. The Phase 10 watchdog must restart the stream after eviction.
3. **The phone must be unlocked when the camera starts.** Once streaming, the stream keeps running with the screen off. Phase 10 start-up must wake and unlock the phone first; the method is to be decided (no PIN stored in files).
4. **Lighting at the desk is backlit** (window behind the user): poor for tracking. The final setup needs front lighting.

## Pending (needs user)
- [ ] Full benchmark: user standing 1.5–2 m in front of the back camera, phone landscape at chest height (~4 min). Run: `npm run dev` then `node run.mjs bench full`.
- [ ] Latency test over USB: back camera pointed at the monitor (~40 s; the screen flashes black/white once per second). Run: `node run.mjs latency latency-usb`.
- [x] USB stability: 42.6 min at 29.9 fps avg, no stalls, until the cable was unplugged.
- [ ] Full 60-min USB run once the phone is mounted (with a charger that keeps the battery from sitting at 20%).
- [ ] Charging: test a USB 3 port, a powered hub, or a charger with data pass-through so the phone charges while streaming.
- [ ] Exit gate check: stream stable 1 h over USB, latency < 150 ms, pose + segmentation ≥ 20 fps at 720p.

## Files
- `spike/benchmark/`: benchmark page (`src/main.ts`), runner (`run.mjs`), stability monitor (`monitor.py`), results in `results/`.
- MediaPipe models stored locally in `spike/benchmark/public/models/` (offline).
