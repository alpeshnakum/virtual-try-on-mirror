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

**Pending**
- Phase 0: full 60-minute USB run with the phone mounted, charging while streaming, full benchmark (person in frame), USB latency test, physical setup check, exit gate.
