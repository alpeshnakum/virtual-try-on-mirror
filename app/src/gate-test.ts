import { FRAMING, SMOOTHING } from "./config";
import { L_HIP, L_SHOULDER, R_HIP, R_SHOULDER, type BodyState } from "./body-state";
import type { Tracker } from "./tracker";

const STILL_POINTS = [L_SHOULDER, R_SHOULDER, 13, 14, L_HIP, R_HIP];
const STILL_MS = 10_000;
const COUNTDOWN_MS = 15_000;
const ROUNDS = 3;
const OUT_MS = 1500;
const ROUND_TIMEOUT_MS = 30_000;
const SETTLE_MS = 2000;
const PRESENT_SHARE = 0.8;
const STILL_MAX_MEAN_PX = 1.5;
const STILL_MAX_P95_PX = 4;
const RECOVERY_MAX_MS = 500;

type Phase = "intro" | "countdown" | "waitTracked" | "still" | "goOut" | "comeBack" | "done";
type Round = {
  round: number;
  recoveryMs: number | null;
  poseAfterInMs: number | null;
  trackedAfterPoseMs: number | null;
  error: string | null;
};

class Motion {
  private readonly prev: Float32Array;
  private hasPrev = false;
  private readonly steps: number[] = [];
  private readonly sum = new Float64Array(STILL_POINTS.length * 4);
  private n = 0;

  constructor() {
    this.prev = new Float32Array(STILL_POINTS.length * 2);
  }

  add(points: Float32Array) {
    STILL_POINTS.forEach((p, i) => {
      const x = points[2 * p];
      const y = points[2 * p + 1];
      if (this.hasPrev) this.steps.push(Math.hypot(x - this.prev[2 * i], y - this.prev[2 * i + 1]));
      this.prev[2 * i] = x;
      this.prev[2 * i + 1] = y;
      this.sum[4 * i] += x;
      this.sum[4 * i + 1] += y;
      this.sum[4 * i + 2] += x * x;
      this.sum[4 * i + 3] += y * y;
    });
    this.hasPrev = true;
    this.n++;
  }

  gap() {
    this.hasPrev = false;
  }

  summary() {
    const sorted = [...this.steps].sort((a, b) => a - b);
    let spread = 0;
    STILL_POINTS.forEach((_, i) => {
      const mx = this.sum[4 * i] / this.n;
      const my = this.sum[4 * i + 1] / this.n;
      spread += Math.sqrt(Math.max(0, this.sum[4 * i + 2] / this.n - mx * mx + this.sum[4 * i + 3] / this.n - my * my));
    });
    return {
      meanStepPx: round(sorted.reduce((a, b) => a + b, 0) / Math.max(1, sorted.length)),
      p95StepPx: round(sorted[Math.floor(sorted.length * 0.95)] ?? 0),
      spreadPx: round(spread / STILL_POINTS.length),
    };
  }
}

function round(v: number) {
  return Math.round(v * 10) / 10;
}

declare global {
  interface Window {
    __results?: unknown;
    __done?: boolean;
  }
}

// Phase 1 exit gate: keypoints stable when standing still, and tracking back < 0.5 s after re-entering the frame.
export class GateTest {
  private readonly panel: HTMLElement;
  private phase: Phase = "intro";
  private phaseStart = 0;
  private lastText = "";
  private stillMs = 0;
  private lastFrame = 0;
  private prevTracked = false;
  private raw = new Motion();
  private smooth = new Motion();
  private coverages: number[] = [];
  private coverageRef = 0;
  private round = 1;
  private outSince = 0;
  private inAt: number | null = null;
  private poseAt: number | null = null;
  private trackedAt: number | null = null;
  private readonly rounds: Round[] = [];
  private stillResult: unknown = null;

  constructor(panel: HTMLElement) {
    this.panel = panel;
    panel.hidden = false;
    panel.innerHTML = "Phase 1 test: click Start, then stand 1.5–2 m away facing the camera";
    const button = document.createElement("button");
    button.textContent = "Start";
    button.onclick = () => {
      button.remove();
      this.go("countdown", performance.now());
    };
    panel.append(button);
  }

  get wantsMask() {
    return this.phase === "goOut" || this.phase === "comeBack";
  }

  update(now: number, tracker: Tracker, body: BodyState, raw: Float32Array, smooth: Float32Array) {
    const dt = this.lastFrame ? now - this.lastFrame : 0;
    this.lastFrame = now;
    const tracked = body.state === "tracked" && tracker.found;
    switch (this.phase) {
      case "countdown": {
        const left = Math.ceil((COUNTDOWN_MS - (now - this.phaseStart)) / 1000);
        if (left <= 0) this.go("waitTracked", now);
        else this.show(`Stand 1.5–2 m away facing the camera · starting in ${left}`);
        break;
      }
      case "waitTracked":
        this.show("Waiting for tracking · follow the message at the bottom");
        if (tracked) this.go("still", now);
        break;
      case "still":
        if (tracked) {
          if (this.prevTracked) this.stillMs += dt;
          this.raw.add(raw);
          this.smooth.add(smooth);
          if (tracker.maskFresh) this.coverages.push(tracker.coverage);
        } else {
          this.raw.gap();
          this.smooth.gap();
        }
        this.prevTracked = tracked;
        this.show(`Stand still with your arms down · ${Math.ceil((STILL_MS - this.stillMs) / 1000)} s`);
        if (this.stillMs >= STILL_MS) {
          this.stillResult = { trackedSeconds: round(this.stillMs / 1000), raw: this.raw.summary(), smooth: this.smooth.summary() };
          const sorted = [...this.coverages].sort((a, b) => a - b);
          this.coverageRef = Math.max(0.01, sorted[Math.floor(sorted.length / 2)] ?? 0);
          this.go("goOut", now);
        }
        break;
      case "goOut":
        this.show(`Round ${this.round}/${ROUNDS}: walk out of the frame to the side`);
        if (tracker.found || body.state !== "none") this.outSince = now;
        else if (now - this.outSince >= OUT_MS) this.go("comeBack", now);
        if (now - this.phaseStart > ROUND_TIMEOUT_MS) this.endRound("never left the frame");
        break;
      case "comeBack":
        this.show(`Round ${this.round}/${ROUNDS}: walk back in and face the camera`);
        if (this.inAt === null && tracker.maskFresh && tracker.coverage >= this.coverageRef * PRESENT_SHARE) this.inAt = now;
        if (this.poseAt === null && tracker.found) this.poseAt = now;
        if (this.trackedAt === null && body.state === "tracked") this.trackedAt = now;
        if (this.trackedAt !== null && (this.inAt !== null || now - this.trackedAt > SETTLE_MS)) this.endRound(null);
        else if (now - this.phaseStart > ROUND_TIMEOUT_MS) this.endRound("not tracked within 30 s");
        break;
    }
  }

  // Tracking can lock before the body counts as "in" (mask ≥ 80%); that round's recovery is 0.
  private endRound(error: string | null) {
    const { inAt, poseAt, trackedAt } = this;
    const diff = (a: number | null, b: number | null) => (a === null || b === null ? null : Math.round(a - b));
    const recovery = diff(trackedAt, inAt);
    this.rounds.push({
      round: this.round,
      recoveryMs: recovery === null ? null : Math.max(0, recovery),
      poseAfterInMs: diff(poseAt, inAt),
      trackedAfterPoseMs: diff(trackedAt, poseAt),
      error: error ?? (inAt === null ? "body never reached 80% of its standing-still mask size" : null),
    });
    if (this.round++ < ROUNDS) this.go("goOut", performance.now());
    else this.finish();
  }

  private finish() {
    const still = this.stillResult as { smooth: { meanStepPx: number; p95StepPx: number } };
    const recoveries = this.rounds.map((r) => r.recoveryMs);
    const maxRecoveryMs = recoveries.includes(null) ? null : Math.max(...(recoveries as number[]));
    const stillPass = still.smooth.meanStepPx <= STILL_MAX_MEAN_PX && still.smooth.p95StepPx <= STILL_MAX_P95_PX;
    const recoveryPass = maxRecoveryMs !== null && maxRecoveryMs < RECOVERY_MAX_MS;
    const results = {
      still: this.stillResult,
      coverageRef: round(this.coverageRef * 100),
      rounds: this.rounds,
      maxRecoveryMs,
      gate: { stillPass, recoveryPass },
      criteria: { stillMaxMeanPx: STILL_MAX_MEAN_PX, stillMaxP95Px: STILL_MAX_P95_PX, recoveryMaxMs: RECOVERY_MAX_MS },
      stats: window.__stats,
      config: { SMOOTHING, FRAMING },
    };
    this.phase = "done";
    this.panel.innerHTML = `Test done · still ${stillPass ? "PASS" : "FAIL"} · recovery ${recoveryPass ? "PASS" : "FAIL"}<br>`;
    const pre = document.createElement("pre");
    pre.textContent = JSON.stringify({ still: results.still, rounds: results.rounds }, null, 1);
    this.panel.append(pre);
    window.__results = results;
    window.__done = true;
  }

  private go(phase: Phase, now: number) {
    this.phase = phase;
    this.phaseStart = now;
    this.outSince = now;
    this.inAt = null;
    this.poseAt = null;
    this.trackedAt = null;
  }

  private show(text: string) {
    if (text === this.lastText) return;
    this.lastText = text;
    this.panel.textContent = text;
  }
}
