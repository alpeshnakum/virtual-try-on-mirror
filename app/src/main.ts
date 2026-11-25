import { BodyState, guidance } from "./body-state";
import { Camera, type CameraStatus } from "./camera";
import { PRESENCE, SMOOTHING } from "./config";
import { Debug } from "./debug";
import { GateTest } from "./gate-test";
import { OneEuroFilter } from "./one-euro";
import { LANDMARKS, Tracker } from "./tracker";

const video = document.getElementById("video") as HTMLVideoElement;
const view = document.getElementById("view") as HTMLCanvasElement;
const ctx = view.getContext("2d", { alpha: false })!;
const guideEl = document.getElementById("guide")!;
const params = new URLSearchParams(location.search);

let W = view.width;
let H = view.height;
const raw = new Float32Array(LANDMARKS * 2);
const smooth = new Float32Array(LANDMARKS * 2);
const filter = new OneEuroFilter(LANDMARKS * 2, SMOOTHING.minCutoff, SMOOTHING.beta, SMOOTHING.dCutoff);
const tracker = new Tracker();
const body = new BodyState();
const debug = new Debug(document.getElementById("debug")!, params.has("debug"));
const test = params.has("test") ? new GateTest(document.getElementById("test")!) : null;

let handle = 0;
let frame = 0;
let lastTimestamp = 0;
let guideText = "";
let trackerError = "";

function setGuide(text: string) {
  if (text === guideText) return;
  guideText = text;
  guideEl.textContent = text;
}

const camera = new Camera(
  video,
  (status: CameraStatus) => {
    if (status !== "live") setGuide(status === "lost" ? "Camera disconnected · reconnecting…" : "Connecting to the camera…");
  },
  () => {
    if (handle) video.cancelVideoFrameCallback(handle);
    handle = video.requestVideoFrameCallback(onFrame);
  },
);

// A phone held upright gives a tall picture: keep the canvas at the video's shape, long side 1920.
function fitCanvas() {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return;
  const scale = 1920 / Math.max(vw, vh);
  const w = Math.round(vw * scale);
  const h = Math.round(vh * scale);
  if (w === W && h === H) return;
  view.width = W = w;
  view.height = H = h;
  filter.reset();
}

function onFrame(now: number) {
  handle = video.requestVideoFrameCallback(onFrame);
  camera.frameArrived();
  fitCanvas();
  if (!tracker.ready) {
    ctx.drawImage(video, 0, 0, W, H);
    setGuide(trackerError || "Loading…");
    return;
  }
  const t0 = performance.now();
  const timestamp = (lastTimestamp = Math.max(lastTimestamp + 1, Math.round(now)));
  const wantMask = (debug.visible && debug.maskOn) || !!test?.wantsMask || frame++ % PRESENCE.maskEveryNFrames === 0;
  try {
    tracker.process(video, timestamp, wantMask);
  } catch (error) {
    ctx.drawImage(video, 0, 0, W, H);
    setGuide(`Tracking error: ${error}`);
    return;
  }
  if (tracker.found) {
    for (let i = 0; i < raw.length; i += 2) {
      raw[i] = tracker.landmarks[i] * W;
      raw[i + 1] = tracker.landmarks[i + 1] * H;
    }
    filter.filter(raw, timestamp, smooth);
  } else {
    filter.reset();
  }
  body.update(tracker.found ? smooth : null, tracker.visibility, W, H, timestamp);

  ctx.drawImage(video, 0, 0, W, H);
  debug.draw(ctx, tracker, raw, smooth);
  setGuide(guidance(body.state, body.centerX));
  test?.update(now, tracker, body, raw, smooth);

  debug.record(performance.now() - t0, tracker, {
    state: body.state,
    shoulderPct: Math.round(body.shoulderRatio * 1000) / 10,
    coveragePct: Math.round(tracker.coverage * 1000) / 10,
    camera: camera.status,
    video: `${video.videoWidth}x${video.videoHeight}`,
  });
}

window.addEventListener("keydown", (e) => {
  if (e.key === "f") void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());
});

void tracker.init().catch((error) => setGuide((trackerError = `Tracking failed to load: ${error}`)));
void camera.open();
