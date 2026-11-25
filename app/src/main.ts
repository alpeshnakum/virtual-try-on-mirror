import { BodyState, guidance } from "./body-state";
import { Camera, type CameraStatus } from "./camera";
import { PRESENCE, SMOOTHING } from "./config";
import { Debug } from "./debug";
import type { Garment } from "./garment";
import { loadGarment } from "./garment-layers";
import { GateTest } from "./gate-test";
import { OneEuroFilter } from "./one-euro";
import { OverlayTest } from "./overlay-test";
import { Realistic } from "./realistic/realistic";
import { Fitter } from "./render/fit";
import { WebGLRenderer } from "./render/webgl-renderer";
import type { TryOn3D } from "./three/try-on";
import { LANDMARKS, Tracker } from "./tracker";

type Loaded = Awaited<ReturnType<typeof loadGarment>>;

const NAME_MS = 2000;

const video = document.getElementById("video") as HTMLVideoElement;
const view = document.getElementById("view") as HTMLCanvasElement;
const ctx = view.getContext("2d", { alpha: false })!;
const overlay = document.getElementById("overlay") as HTMLCanvasElement;
const overlayCtx = overlay.getContext("2d")!;
const nameEl = document.getElementById("garment-name")!;
const guideEl = document.getElementById("guide")!;
const params = new URLSearchParams(location.search);

let W = view.width;
let H = view.height;
const raw = new Float32Array(LANDMARKS * 2);
const smooth = new Float32Array(LANDMARKS * 2);
const filter = new OneEuroFilter(LANDMARKS * 2, SMOOTHING.minCutoff, SMOOTHING.beta, SMOOTHING.dCutoff);
// World landmarks are filtered in millimetres, close to the display-pixel scale SMOOTHING is tuned for.
const rawWorld = new Float32Array(LANDMARKS * 3);
const smoothWorld = new Float32Array(LANDMARKS * 3);
const worldFilter = new OneEuroFilter(LANDMARKS * 3, SMOOTHING.minCutoff, SMOOTHING.beta, SMOOTHING.dCutoff);
const tracker = new Tracker();
const body = new BodyState();
const debug = new Debug(document.getElementById("debug")!, params.has("debug"));
const testEl = document.getElementById("test")!;
const overlayTest = params.get("test") === "overlay" ? new OverlayTest(testEl) : null;
const test = params.has("test") && !overlayTest ? new GateTest(testEl) : null;
const renderer = new WebGLRenderer(document.getElementById("garment") as HTMLCanvasElement);
const fitter = new Fitter();
const realistic = new Realistic(
  document.getElementById("realistic") as HTMLVideoElement,
  document.getElementById("realistic-badge")!,
  () => camera.mediaStream,
);

let handle = 0;
let frame = 0;
let lastTimestamp = 0;
let guideText = "";
let trackerError = "";
let garmentIds: string[] = [];
let garmentIndex = 0;
// The garment being drawn, null until the first one has loaded.
let shownId: string | null = null;
let garmentOn = true;
let preload: { id: string; loaded: Promise<Loaded> } | null = null;
let switchRequest = 0;
let nameTimer = 0;
let garmentName = "";
let mode3d = params.get("mode") === "3d";
let tryOn3d: TryOn3D | null = null;
let loading3d: Promise<void> | null = null;

function setGuide(text: string) {
  if (text === guideText) return;
  guideText = text;
  guideEl.textContent = text;
}

const camera = new Camera(
  video,
  (status: CameraStatus) => {
    if (status !== "live") setGuide(status === "lost" ? "Camera disconnected · reconnecting…" : "Connecting to the camera…");
    if (status === "lost") realistic.cameraLost();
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
  view.width = overlay.width = W = w;
  view.height = overlay.height = H = h;
  renderer.resize(w, h);
  tryOn3d?.resize(w, h);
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
  const wantMask = (debug.visible && debug.maskOn) || !!test?.wantsMask || !!overlayTest?.wantsMask || frame++ % PRESENCE.maskEveryNFrames === 0;
  try {
    tracker.process(video, timestamp, wantMask);
  } catch (error) {
    ctx.drawImage(video, 0, 0, W, H);
    renderer.draw(fitter.update(smooth, "none", now, false));
    tryOn3d?.update(smooth, smoothWorld, tracker.visibility, "none", now, false);
    setGuide(`Tracking error: ${error}`);
    return;
  }
  if (tracker.found) {
    for (let i = 0; i < raw.length; i += 2) {
      raw[i] = tracker.landmarks[i] * W;
      raw[i + 1] = tracker.landmarks[i + 1] * H;
    }
    filter.filter(raw, timestamp, smooth);
    for (let i = 0; i < rawWorld.length; i++) rawWorld[i] = tracker.world[i] * 1000;
    worldFilter.filter(rawWorld, timestamp, smoothWorld);
  } else {
    filter.reset();
    worldFilter.reset();
  }
  body.update(tracker.found ? smooth : null, tracker.visibility, W, H, timestamp);
  realistic.update(body.state, shownId);

  ctx.drawImage(video, 0, 0, W, H);
  const show = garmentOn && !realistic.showing;
  const fit = fitter.update(smooth, body.state, now, show && !mode3d);
  renderer.draw(fit);
  tryOn3d?.update(smooth, smoothWorld, tracker.visibility, body.state, now, show && mode3d);
  debug.draw(overlayCtx, tracker, raw, smooth);
  // The 3D garment shows a turned body's side, so it doesn't ask to face the camera.
  setGuide(guidance(mode3d && body.state === "sideways" ? "tracked" : body.state, body.centerX));
  // Tests that read the garment (renderer.readCoverage) must run here, after renderer.draw in the same frame.
  test?.update(now, tracker, body, raw, smooth);
  overlayTest?.update(now, tracker, body, smooth, renderer, fit, shownId);

  debug.record(performance.now() - t0, tracker, {
    state: body.state,
    shoulderPct: Math.round(body.shoulderRatio * 1000) / 10,
    coveragePct: Math.round(tracker.coverage * 1000) / 10,
    camera: camera.status,
    video: `${video.videoWidth}x${video.videoHeight}`,
    garment: realistic.showing ? "realistic" : !garmentOn ? "off" : mode3d ? `3d:${tryOn3d?.shownId ?? "loading"}` : (shownId ?? "loading"),
  });
}

function showName(text: string) {
  nameEl.textContent = text;
  nameEl.classList.add("on");
  clearTimeout(nameTimer);
  nameTimer = window.setTimeout(() => nameEl.classList.remove("on"), NAME_MS);
}

function load(id: string) {
  const loaded = loadGarment(id);
  loaded.catch(() => undefined);
  return loaded;
}

// The old garment stays on screen until the new one is ready; a newer switch cancels an older one.
async function show(index: number, step: number) {
  const id = garmentIds[index];
  const request = ++switchRequest;
  try {
    const { garment, layers } = await (preload?.id === id ? preload.loaded : load(id));
    if (request !== switchRequest) return;
    fitter.setGarment(garment, layers);
    renderer.setGarment(garment, layers);
    shownId = id;
    garmentName = garment.name;
    if (!mode3d) showName(garment.name);
  } catch (error) {
    if (request === switchRequest) showName(String(error));
    console.error(error);
    return;
  }
  const nextId = garmentIds[(index + step + garmentIds.length) % garmentIds.length];
  preload = nextId === id ? null : { id: nextId, loaded: load(nextId) };
}

async function loadCatalog() {
  const ids = (await (await fetch("/garments/index.json", { cache: "no-store" })).json()) as string[];
  const ready = await Promise.all(
    ids.map(async (id) => {
      try {
        const res = await fetch(`/garments/${id}/garment.json`, { cache: "no-store" });
        return ((await res.json()) as Garment).status === "ready" ? id : null;
      } catch {
        return null;
      }
    }),
  );
  garmentIds = ready.filter((id) => id !== null);
  if (garmentIds.length) await show(0, 1);
  else showName("No garments ready");
}

// three.js loads only when 3D mode is first used, so the default 2D mode stays light.
function start3d() {
  loading3d ??= import("./three/try-on")
    .then(({ TryOn3D }) => {
      tryOn3d = new TryOn3D(document.getElementById("garment3d") as HTMLCanvasElement, view, (text) => mode3d && showName(text));
      tryOn3d.resize(W, H);
      return tryOn3d.loadCatalog();
    })
    .catch((error) => {
      console.error(error);
      showName(`3D mode failed to load: ${error}`);
    });
}

window.addEventListener("keydown", (e) => {
  if (e.key === "f") void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());
  if (e.key === "g") garmentOn = !garmentOn;
  if (e.key === "r" && !e.repeat) realistic.toggle();
  if (e.key === "3" && !e.repeat) {
    mode3d = !mode3d;
    if (mode3d) start3d();
    const name = mode3d ? tryOn3d?.name : garmentName;
    if (name) showName(name);
  }
  if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && mode3d) tryOn3d?.step(e.key === "ArrowRight" ? 1 : -1);
  else if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && garmentIds.length > 1) {
    const step = e.key === "ArrowRight" ? 1 : -1;
    garmentIndex = (garmentIndex + step + garmentIds.length) % garmentIds.length;
    void show(garmentIndex, step);
  }
});

void tracker.init().catch((error) => setGuide((trackerError = `Tracking failed to load: ${error}`)));
void camera.open();
void loadCatalog().catch((error) => showName(`Garments failed to load: ${error}`));
if (params.has("realistic")) realistic.toggle();
if (mode3d) start3d();
