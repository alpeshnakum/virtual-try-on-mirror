import { L_HIP, L_SHOULDER, R_HIP, R_SHOULDER, type BodyState } from "./body-state";
import type { Fit, GarmentRenderer } from "./render/types";
import { MASK_H, MASK_W, type Tracker } from "./tracker";

const POSES = [
  { name: "armsDown", prompt: "Arms down by your sides" },
  { name: "armsOut", prompt: "Arms straight out to the sides" },
  { name: "armsUp", prompt: "Raise both arms above your shoulders" },
  { name: "leanLeft", prompt: "Lean your upper body to your left" },
  { name: "leanRight", prompt: "Lean your upper body to your right" },
  { name: "stepCloser", prompt: "Step closer · keep your hips in view" },
  { name: "stepBack", prompt: "Step back, a little behind where you started" },
];

const COUNTDOWN_MS = 15_000;
const START_TIMEOUT_MS = 60_000;
const READY_MS = 2000;
const MEASURE_MS = 4000;
const POSE_TIMEOUT_MS = 20_000;
const SWITCH_TIMEOUT_MS = 5000;

const MIN_GARMENTS = 3;
const MIN_FPS = 20;
const MAX_SPILL = 0.15;
const MIN_TORSO_COVER = 0.85;

const GARMENT_ON = 128;
// Mask alpha is person confidence × 150, so 75 is confidence 0.5.
const PERSON_ON = 75;

const L_ELBOW = 13;
const R_ELBOW = 14;
const TORSO = [L_SHOULDER, R_SHOULDER, R_HIP, L_HIP];

type Phase = "intro" | "countdown" | "waitStart" | "ready" | "measure" | "switch" | "done";

type PoseResult = {
  pose: string;
  frames: number;
  trackedSeconds: number;
  fps: number | null;
  minFps: number | null;
  spillPct: number | null;
  torsoCoverPct: number | null;
  emptyFrames: number;
  hiddenFrames: number;
  // Evidence the pose was held, not a criterion. tiltDeg > 0 leans to the wearer's left; elbowLift is
  // elbow height above the shoulders in torso lengths (about -0.6 arms down, 0 out, > 0.3 raised).
  posture: { shoulderPx: number; tiltDeg: number; elbowLift: number } | null;
  fails: string[];
  error: string | null;
  pass: boolean;
};

type GarmentResult = { id: string; poses: PoseResult[]; pass: boolean };

class PoseStats {
  frames = 0;
  trackedMs = 0;
  spillSum = 0;
  spillFrames = 0;
  coverSum = 0;
  coverFrames = 0;
  fpsSum = 0;
  fpsFrames = 0;
  minFps = Infinity;
  emptyFrames = 0;
  hiddenFrames = 0;
  postureFrames = 0;
  shoulderSum = 0;
  tiltSum = 0;
  liftSum = 0;

  summary(pose: string, error: string | null): PoseResult {
    const avg = (sum: number, n: number) => (n ? sum / n : null);
    const fps = avg(this.fpsSum, this.fpsFrames);
    const spill = avg(this.spillSum, this.spillFrames);
    const cover = avg(this.coverSum, this.coverFrames);
    const fails: string[] = [];
    if (this.frames === 0) fails.push("no frames with a fresh mask");
    else {
      if (fps === null || fps < MIN_FPS) fails.push("fps");
      if (spill === null) fails.push("no garment visible");
      else if (spill > MAX_SPILL) fails.push("spill");
      if (cover === null) fails.push("no person mask in the torso");
      else if (cover < MIN_TORSO_COVER) fails.push("torso cover");
    }
    const n = this.postureFrames;
    return {
      pose,
      frames: this.frames,
      trackedSeconds: round(this.trackedMs / 1000),
      fps: fps === null ? null : round(fps),
      minFps: this.fpsFrames ? this.minFps : null,
      spillPct: spill === null ? null : round(spill * 100),
      torsoCoverPct: cover === null ? null : round(cover * 100),
      emptyFrames: this.emptyFrames,
      hiddenFrames: this.hiddenFrames,
      posture: n
        ? { shoulderPx: round(this.shoulderSum / n), tiltDeg: round(this.tiltSum / n), elbowLift: round2(this.liftSum / n) }
        : null,
      fails,
      error,
      pass: error === null && fails.length === 0,
    };
  }
}

function round(v: number) {
  return Math.round(v * 10) / 10;
}

function round2(v: number) {
  return Math.round(v * 100) / 100;
}

declare global {
  interface Window {
    __results?: unknown;
    __done?: boolean;
  }
}

// Phase 3 exit gate: every ready garment stays on the body (little spill, torso covered) at ≥ 20 fps
// through arms down/out/up, leaning and stepping. Garments are cycled with the app's ArrowRight key.
export class OverlayTest {
  private readonly panel: HTMLElement;
  private phase: Phase = "intro";
  private phaseStart = 0;
  private poseStart = 0;
  private lastText = "";
  private lastFrame = 0;
  private prevTracked = false;
  private poseIndex = 0;
  private stats = new PoseStats();
  private garment: GarmentResult | null = null;
  private readonly garments: GarmentResult[] = [];
  private readonly coverage = new Uint8Array(MASK_W * MASK_H);
  private readonly qx = new Float64Array(4);
  private readonly qy = new Float64Array(4);
  private readonly xs = new Float64Array(4);

  constructor(panel: HTMLElement) {
    this.panel = panel;
    panel.hidden = false;
    panel.textContent = `Phase 3 test: click Start, then stand 1.5–2 m away facing the camera · ${POSES.length} poses per garment`;
    const button = document.createElement("button");
    button.textContent = "Start";
    button.onclick = () => {
      button.remove();
      this.go("countdown", performance.now());
    };
    panel.append(button);
  }

  get wantsMask() {
    return this.phase === "measure";
  }

  update(
    now: number,
    tracker: Tracker,
    body: BodyState,
    smooth: Float32Array,
    renderer: GarmentRenderer,
    fit: Fit | null,
    garmentId: string | null,
  ) {
    const dt = this.lastFrame ? now - this.lastFrame : 0;
    this.lastFrame = now;
    const tracked = body.state === "tracked" && tracker.found;
    switch (this.phase) {
      case "countdown": {
        const left = Math.ceil((COUNTDOWN_MS - (now - this.phaseStart)) / 1000);
        if (left <= 0) this.go("waitStart", now);
        else this.show(`Stand 1.5–2 m away facing the camera, arms down · starting in ${left}`);
        break;
      }
      case "waitStart":
        if (tracked && garmentId !== null) this.startGarment(garmentId, now);
        else if (now - this.phaseStart > START_TIMEOUT_MS) {
          const error = garmentId === null ? "no garment shown within 60 s" : "not tracked within 60 s";
          this.finish(error, error);
        } else this.show(garmentId === null ? "Waiting for a garment to load" : "Waiting for tracking · follow the message at the bottom");
        break;
      case "ready": {
        const left = Math.ceil((READY_MS - (now - this.phaseStart)) / 1000);
        if (left <= 0) this.go("measure", now);
        else this.show(`${POSES[this.poseIndex].prompt} · get ready ${left} · ${this.label()}`);
        break;
      }
      case "measure": {
        const counts = tracked && garmentId === this.garment!.id;
        if (counts) {
          if (this.prevTracked) this.stats.trackedMs += dt;
          this.sample(tracker, smooth, renderer, fit);
        }
        this.prevTracked = counts;
        const prompt = POSES[this.poseIndex].prompt;
        if (this.stats.trackedMs >= MEASURE_MS) this.endPose(null, now);
        else if (now - this.poseStart > POSE_TIMEOUT_MS)
          this.endPose(`tracked ${round(this.stats.trackedMs / 1000)} of ${MEASURE_MS / 1000} s within ${POSE_TIMEOUT_MS / 1000} s`, now);
        else if (counts) this.show(`${prompt} · hold ${Math.ceil((MEASURE_MS - this.stats.trackedMs) / 1000)} s · ${this.label()}`);
        else this.show(`${prompt} · waiting for tracking · ${this.label()}`);
        break;
      }
      case "switch":
        if (garmentId !== null && garmentId !== this.garment!.id) {
          if (this.garments.some((g) => g.id === garmentId)) this.finish(`cycled back to ${garmentId}`);
          else this.startGarment(garmentId, now);
        } else if (now - this.phaseStart > SWITCH_TIMEOUT_MS)
          this.finish(`garment did not change within ${SWITCH_TIMEOUT_MS / 1000} s of ArrowRight`);
        else this.show("Next garment…");
        break;
    }
  }

  private sample(tracker: Tracker, smooth: Float32Array, renderer: GarmentRenderer, fit: Fit | null) {
    const s = this.stats;
    const fps = window.__stats?.fps;
    if (fps !== undefined) {
      s.fpsSum += fps;
      s.fpsFrames++;
      if (fps < s.minFps) s.minFps = fps;
    }
    if (!fit?.visible) s.hiddenFrames++;

    const lx = smooth[2 * L_SHOULDER];
    const ly = smooth[2 * L_SHOULDER + 1];
    const rx = smooth[2 * R_SHOULDER];
    const ry = smooth[2 * R_SHOULDER + 1];
    const mx = (lx + rx) / 2;
    const my = (ly + ry) / 2;
    const hx = (smooth[2 * L_HIP] + smooth[2 * R_HIP]) / 2;
    const hy = (smooth[2 * L_HIP + 1] + smooth[2 * R_HIP + 1]) / 2;
    const torsoLen = Math.hypot(mx - hx, my - hy);
    if (torsoLen >= 1) {
      s.shoulderSum += Math.hypot(lx - rx, ly - ry);
      s.tiltSum += (Math.atan2(mx - hx, hy - my) * 180) / Math.PI;
      s.liftSum += (ly - smooth[2 * L_ELBOW + 1] + ry - smooth[2 * R_ELBOW + 1]) / 2 / torsoLen;
      s.postureFrames++;
    }

    const { width, height } = renderer.canvas;
    if (!tracker.maskFresh || !width || !height) return;
    const cov = this.coverage;
    renderer.readCoverage(cov, MASK_W, MASK_H);
    const px = tracker.mask.data;
    s.frames++;

    let garment = 0;
    let spill = 0;
    for (let i = 0; i < cov.length; i++) {
      if (cov[i] <= GARMENT_ON) continue;
      garment++;
      if (px[4 * i + 3] < PERSON_ON) spill++;
    }
    if (garment === 0) s.emptyFrames++;
    else {
      s.spillSum += spill / garment;
      s.spillFrames++;
    }

    const { qx, qy, xs } = this;
    const sx = MASK_W / width;
    const sy = MASK_H / height;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let k = 0; k < 4; k++) {
      qx[k] = smooth[2 * TORSO[k]] * sx;
      qy[k] = smooth[2 * TORSO[k] + 1] * sy;
      if (qy[k] < minY) minY = qy[k];
      if (qy[k] > maxY) maxY = qy[k];
    }
    // Scanline fill (even-odd) at pixel centers, so a twisted quad is still handled.
    let person = 0;
    let covered = 0;
    const y1 = Math.min(MASK_H - 1, Math.floor(maxY));
    for (let y = Math.max(0, Math.floor(minY)); y <= y1; y++) {
      const cy = y + 0.5;
      let n = 0;
      for (let k = 0; k < 4; k++) {
        const ay = qy[k];
        const by = qy[(k + 1) & 3];
        if ((ay <= cy) === (by <= cy)) continue;
        const x = qx[k] + ((cy - ay) * (qx[(k + 1) & 3] - qx[k])) / (by - ay);
        let j = n++;
        for (; j > 0 && xs[j - 1] > x; j--) xs[j] = xs[j - 1];
        xs[j] = x;
      }
      for (let k = 0; k + 1 < n; k += 2) {
        const to = Math.min(MASK_W - 1, Math.ceil(xs[k + 1] - 0.5) - 1);
        for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)); x <= to; x++) {
          const i = y * MASK_W + x;
          if (px[4 * i + 3] < PERSON_ON) continue;
          person++;
          if (cov[i] > GARMENT_ON) covered++;
        }
      }
    }
    if (person > 0) {
      s.coverSum += covered / person;
      s.coverFrames++;
    }
  }

  private startGarment(id: string, now: number) {
    this.garment = { id, poses: [], pass: false };
    this.garments.push(this.garment);
    this.poseIndex = 0;
    this.startPose(now);
  }

  private startPose(now: number) {
    this.stats = new PoseStats();
    this.poseStart = now;
    this.go("ready", now);
  }

  private endPose(error: string | null, now: number) {
    const garment = this.garment!;
    garment.poses.push(this.stats.summary(POSES[this.poseIndex].name, error));
    if (++this.poseIndex < POSES.length) {
      this.startPose(now);
      return;
    }
    garment.pass = garment.poses.every((p) => p.pass);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
    this.go("switch", now);
  }

  private finish(stopReason: string, error: string | null = null) {
    const tested = this.garments.length;
    const enough = tested >= MIN_GARMENTS;
    const pass = error === null && enough && this.garments.every((g) => g.pass);
    const results = {
      test: "overlay",
      pass,
      error,
      stopReason,
      garmentsTested: tested,
      garments: this.garments,
      criteria: {
        minGarments: MIN_GARMENTS,
        minFps: MIN_FPS,
        maxSpillPct: MAX_SPILL * 100,
        minTorsoCoverPct: MIN_TORSO_COVER * 100,
        garmentCoverageAbove: GARMENT_ON,
        personMaskAlphaAtLeast: PERSON_ON,
        maskSize: [MASK_W, MASK_H],
        readyMs: READY_MS,
        measureMs: MEASURE_MS,
        poseTimeoutMs: POSE_TIMEOUT_MS,
      },
      stats: window.__stats,
    };
    this.phase = "done";
    const summary = this.garments.map((g) => `${g.id} ${g.pass ? "PASS" : "FAIL"}`);
    if (!enough) summary.push(`only ${tested}/${MIN_GARMENTS} garments`);
    if (error) summary.push(error);
    this.panel.textContent = `Overlay test done · ${pass ? "PASS" : "FAIL"} · ${summary.join(" · ")}`;
    const pre = document.createElement("pre");
    pre.textContent = this.table();
    this.panel.append(pre);
    window.__results = results;
    window.__done = true;
  }

  private table() {
    const pct = (v: number | null) => (v === null ? "–" : `${v}%`);
    const lines = [
      `${"garment".padEnd(16)}${"pose".padEnd(11)}${"frames".padStart(6)}${"fps".padStart(6)}${"spill".padStart(7)}${"cover".padStart(7)}  result`,
    ];
    for (const g of this.garments)
      for (const p of g.poses)
        lines.push(
          g.id.slice(0, 15).padEnd(16) +
            p.pose.padEnd(11) +
            String(p.frames).padStart(6) +
            String(p.fps ?? "–").padStart(6) +
            pct(p.spillPct).padStart(7) +
            pct(p.torsoCoverPct).padStart(7) +
            `  ${p.pass ? "PASS" : `FAIL ${p.error ?? p.fails.join(", ")}`}`,
        );
    return lines.join("\n");
  }

  private label() {
    return `${this.garment!.id} ${this.poseIndex + 1}/${POSES.length}`;
  }

  private go(phase: Phase, now: number) {
    this.phase = phase;
    this.phaseStart = now;
    this.prevTracked = false;
  }

  private show(text: string) {
    if (text === this.lastText) return;
    this.lastText = text;
    this.panel.textContent = text;
  }
}
