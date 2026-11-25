import { FRAMING } from "./config";

export type State = "none" | "partial" | "tooClose" | "tooFar" | "sideways" | "tracked";

export const L_SHOULDER = 11;
export const R_SHOULDER = 12;
export const L_HIP = 23;
export const R_HIP = 24;

export class BodyState {
  state: State = "none";
  shoulderRatio = 0;
  centerX = 0.5;
  private candidate: State = "none";
  private since = 0;

  update(points: Float32Array | null, visibility: Float32Array, width: number, height: number, timeMs: number) {
    const next = points ? this.classify(points, visibility, width, height) : "none";
    if (next !== this.candidate) {
      this.candidate = next;
      this.since = timeMs;
    }
    const hold = next === "tracked" ? FRAMING.enterMs : FRAMING.leaveMs;
    if (this.state !== this.candidate && timeMs - this.since >= hold) this.state = this.candidate;
  }

  private classify(p: Float32Array, visibility: Float32Array, width: number, height: number): State {
    const mx = width * FRAMING.edgeMargin;
    const my = height * FRAMING.edgeMargin;
    const inside = (i: number) =>
      visibility[i] >= FRAMING.minVisibility &&
      p[2 * i] >= mx &&
      p[2 * i] <= width - mx &&
      p[2 * i + 1] >= my &&
      p[2 * i + 1] <= height - my;

    this.centerX = (p[2 * L_SHOULDER] + p[2 * R_SHOULDER]) / 2 / width;
    if (!inside(L_SHOULDER) || !inside(R_SHOULDER)) return "partial";

    const shoulderW = Math.hypot(p[2 * L_SHOULDER] - p[2 * R_SHOULDER], p[2 * L_SHOULDER + 1] - p[2 * R_SHOULDER + 1]);
    this.shoulderRatio = shoulderW / Math.max(width, height);
    if (this.shoulderRatio > FRAMING.tooCloseShoulderRatio || !inside(L_HIP) || !inside(R_HIP)) return "tooClose";
    if (this.shoulderRatio < FRAMING.tooFarShoulderRatio) return "tooFar";

    const torso = Math.hypot(
      (p[2 * L_SHOULDER] + p[2 * R_SHOULDER] - p[2 * L_HIP] - p[2 * R_HIP]) / 2,
      (p[2 * L_SHOULDER + 1] + p[2 * R_SHOULDER + 1] - p[2 * L_HIP + 1] - p[2 * R_HIP + 1]) / 2,
    );
    if (torso < 1) return "partial";
    if (shoulderW / torso < FRAMING.sidewaysRatio) return "sideways";
    return "tracked";
  }
}

// The view is mirrored, so a body on the right of the camera image appears on the left of the screen.
export function guidance(state: State, centerX: number) {
  switch (state) {
    case "none":
      return "Step into the frame";
    case "partial":
      if (centerX < 0.35) return "← Move to your left";
      if (centerX > 0.65) return "Move to your right →";
      return "Move into the frame";
    case "tooClose":
      return "Step back";
    case "tooFar":
      return "Come closer";
    case "sideways":
      return "Face the camera";
    case "tracked":
      return "";
  }
}
