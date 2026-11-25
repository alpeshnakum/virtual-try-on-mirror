import { FilesetResolver, ImageSegmenter, PoseLandmarker, type MPMask } from "@mediapipe/tasks-vision";
import { MODELS } from "./config";

export const LANDMARKS = 33;
export const MASK_W = 160;
export const MASK_H = 90;

export class Tracker {
  ready = false;
  found = false;
  maskFresh = false;
  coverage = 0;
  poseMs = 0;
  segMs = 0;
  readonly landmarks = new Float32Array(LANDMARKS * 2);
  // MediaPipe world landmarks: metres, origin between the hips, axes as the image (x right, y down, z away).
  readonly world = new Float32Array(LANDMARKS * 3);
  readonly visibility = new Float32Array(LANDMARKS);
  readonly mask = new ImageData(MASK_W, MASK_H);
  private pose: PoseLandmarker | null = null;
  private segmenter: ImageSegmenter | null = null;

  async init() {
    const fileset = await FilesetResolver.forVisionTasks("/wasm");
    const canvas = document.createElement("canvas");
    this.pose = await PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODELS.pose, delegate: "GPU" },
      runningMode: "VIDEO",
      numPoses: 1,
      canvas,
    });
    this.segmenter = await ImageSegmenter.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODELS.segmenter, delegate: "GPU" },
      runningMode: "VIDEO",
      outputConfidenceMasks: true,
      outputCategoryMask: false,
      canvas,
    });
    this.ready = true;
  }

  process(video: HTMLVideoElement, timestamp: number, wantMask: boolean) {
    const t0 = performance.now();
    const result = this.pose!.detectForVideo(video, timestamp);
    const pose = result.landmarks[0];
    const world = result.worldLandmarks[0];
    const t1 = performance.now();
    this.found = !!pose && !!world;
    if (pose && world) {
      for (let i = 0; i < LANDMARKS; i++) {
        this.landmarks[2 * i] = pose[i].x;
        this.landmarks[2 * i + 1] = pose[i].y;
        this.visibility[i] = pose[i].visibility;
        this.world[3 * i] = world[i].x;
        this.world[3 * i + 1] = world[i].y;
        this.world[3 * i + 2] = world[i].z;
      }
    }
    const seg = this.segmenter!.segmentForVideo(video, timestamp);
    const mask = seg.confidenceMasks?.[0];
    this.maskFresh = wantMask && !!mask;
    if (this.maskFresh) this.readMask(mask!);
    seg.close();
    this.poseMs = t1 - t0;
    this.segMs = performance.now() - t1;
  }

  private readMask(mask: MPMask) {
    const data = mask.getAsFloat32Array();
    const { width, height } = mask;
    const px = this.mask.data;
    let sum = 0;
    for (let y = 0; y < MASK_H; y++) {
      const row = Math.floor(((y + 0.5) * height) / MASK_H) * width;
      for (let x = 0; x < MASK_W; x++) {
        const v = data[row + Math.floor(((x + 0.5) * width) / MASK_W)];
        const o = (y * MASK_W + x) * 4;
        sum += v;
        px[o] = 56;
        px[o + 1] = 189;
        px[o + 2] = 248;
        px[o + 3] = v * 150;
      }
    }
    this.coverage = sum / (MASK_W * MASK_H);
  }
}
