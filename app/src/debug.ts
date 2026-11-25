import { PoseLandmarker } from "@mediapipe/tasks-vision";
import { FRAMING } from "./config";
import { LANDMARKS, MASK_H, MASK_W, type Tracker } from "./tracker";

const CONNECTIONS = PoseLandmarker.POSE_CONNECTIONS.filter((c) => c.start > 10 && c.end > 10);

export type Stats = {
  fps: number;
  frameMs: number;
  poseMs: number;
  segMs: number;
  state: string;
  shoulderPct: number;
  coveragePct: number;
  camera: string;
  video: string;
  garment: string;
};

declare global {
  interface Window {
    __stats?: Stats;
  }
}

export class Debug {
  visible: boolean;
  maskOn = false;
  private readonly panel: HTMLElement;
  private readonly maskCanvas = document.createElement("canvas");
  private readonly maskCtx: CanvasRenderingContext2D;
  private drawn = false;
  private frames = 0;
  private frameMsSum = 0;
  private poseMsSum = 0;
  private segMsSum = 0;
  private windowStart = performance.now();

  constructor(panel: HTMLElement, visible: boolean) {
    this.panel = panel;
    this.visible = visible;
    this.maskCanvas.width = MASK_W;
    this.maskCanvas.height = MASK_H;
    this.maskCtx = this.maskCanvas.getContext("2d")!;
    panel.hidden = !visible;
    window.addEventListener("keydown", (e) => {
      if (e.key === "d") panel.hidden = !(this.visible = !this.visible);
      if (e.key === "m") this.maskOn = !this.maskOn;
    });
  }

  // Draws on its own transparent canvas above the garment.
  draw(ctx: CanvasRenderingContext2D, tracker: Tracker, raw: Float32Array, smooth: Float32Array) {
    if (!this.visible && !this.drawn) return;
    const { width, height } = ctx.canvas;
    ctx.clearRect(0, 0, width, height);
    this.drawn = this.visible;
    if (!this.visible) return;
    if (this.maskOn && tracker.maskFresh) {
      this.maskCtx.putImageData(tracker.mask, 0, 0);
      ctx.drawImage(this.maskCanvas, 0, 0, width, height);
    }
    if (!tracker.found) return;
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#4ade80";
    ctx.beginPath();
    for (const { start, end } of CONNECTIONS) {
      if (tracker.visibility[start] < FRAMING.minVisibility || tracker.visibility[end] < FRAMING.minVisibility) continue;
      ctx.moveTo(smooth[2 * start], smooth[2 * start + 1]);
      ctx.lineTo(smooth[2 * end], smooth[2 * end + 1]);
    }
    ctx.stroke();
    ctx.fillStyle = "#f87171";
    for (let i = 11; i < LANDMARKS; i++) {
      if (tracker.visibility[i] < FRAMING.minVisibility) continue;
      ctx.fillRect(raw[2 * i] - 3, raw[2 * i + 1] - 3, 6, 6);
    }
  }

  record(frameMs: number, tracker: Tracker, info: Omit<Stats, "fps" | "frameMs" | "poseMs" | "segMs">) {
    this.frames++;
    this.frameMsSum += frameMs;
    this.poseMsSum += tracker.poseMs;
    this.segMsSum += tracker.segMs;
    const now = performance.now();
    if (now - this.windowStart < 1000) return;
    const n = this.frames;
    const round = (v: number) => Math.round(v * 10) / 10;
    window.__stats = {
      fps: round((n * 1000) / (now - this.windowStart)),
      frameMs: round(this.frameMsSum / n),
      poseMs: round(this.poseMsSum / n),
      segMs: round(this.segMsSum / n),
      ...info,
    };
    this.frames = this.frameMsSum = this.poseMsSum = this.segMsSum = 0;
    this.windowStart = now;
    if (!this.visible) return;
    const s = window.__stats;
    this.panel.textContent = [
      `fps      ${s.fps}`,
      `frame    ${s.frameMs} ms (pose ${s.poseMs} · seg ${s.segMs})`,
      `state    ${s.state}`,
      `shoulder ${s.shoulderPct}% of width`,
      `mask     ${s.coveragePct}% of frame`,
      `camera   ${s.camera}`,
      `video    ${s.video}`,
      `garment  ${s.garment}`,
      "keys     d debug · m mask · f fullscreen · g garment · ←/→ switch · 3 3D · r realistic",
    ].join("\n");
  }
}
