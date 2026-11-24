import {
  DrawingUtils,
  FilesetResolver,
  HandLandmarker,
  ImageSegmenter,
  PoseLandmarker,
} from "@mediapipe/tasks-vision";

type Delegate = "GPU" | "CPU";
type Config = {
  name: string;
  width: number;
  height: number;
  delegate: Delegate;
  pose?: "lite" | "full" | "heavy";
  seg?: "selfie" | "multiclass";
  hands?: boolean;
};

type Stats = { avg: number; p95: number };
type Result = {
  name: string;
  actualSize: string;
  cameraFps: number;
  processedFps: number;
  poseFoundRate: number | null;
  frameMs: Stats;
  poseMs: Stats | null;
  segMs: Stats | null;
  handsMs: Stats | null;
  intervalJitterMs: number;
};

const WARMUP_MS = 2500;
const MEASURE_MS = 10000;

const CONFIGS: Config[] = [
  { name: "camera only 1080p", width: 1920, height: 1080, delegate: "GPU" },
  { name: "camera only 720p", width: 1280, height: 720, delegate: "GPU" },
  { name: "pose lite GPU 720p", width: 1280, height: 720, delegate: "GPU", pose: "lite" },
  { name: "pose full GPU 720p", width: 1280, height: 720, delegate: "GPU", pose: "full" },
  { name: "pose heavy GPU 720p", width: 1280, height: 720, delegate: "GPU", pose: "heavy" },
  { name: "pose lite CPU 720p", width: 1280, height: 720, delegate: "CPU", pose: "lite" },
  { name: "pose full CPU 720p", width: 1280, height: 720, delegate: "CPU", pose: "full" },
  { name: "pose lite + seg GPU 720p", width: 1280, height: 720, delegate: "GPU", pose: "lite", seg: "selfie" },
  { name: "pose full + seg GPU 720p", width: 1280, height: 720, delegate: "GPU", pose: "full", seg: "selfie" },
  { name: "pose full + multiclass seg GPU 720p", width: 1280, height: 720, delegate: "GPU", pose: "full", seg: "multiclass" },
  { name: "pose lite + seg + hands GPU 720p", width: 1280, height: 720, delegate: "GPU", pose: "lite", seg: "selfie", hands: true },
  { name: "pose full + seg + hands GPU 720p", width: 1280, height: 720, delegate: "GPU", pose: "full", seg: "selfie", hands: true },
  { name: "pose full + seg + hands GPU 1080p", width: 1920, height: 1080, delegate: "GPU", pose: "full", seg: "selfie", hands: true },
  { name: "pose full + seg + hands CPU 720p", width: 1280, height: 720, delegate: "CPU", pose: "full", seg: "selfie", hands: true },
];

const MODELS = {
  lite: "/models/pose_landmarker_lite.task",
  full: "/models/pose_landmarker_full.task",
  heavy: "/models/pose_landmarker_heavy.task",
  selfie: "/models/selfie_segmenter.tflite",
  multiclass: "/models/selfie_multiclass_256x256.tflite",
  hands: "/models/hand_landmarker.task",
};

const video = document.getElementById("video") as HTMLVideoElement;
const view = document.getElementById("view") as HTMLCanvasElement;
const ctx = view.getContext("2d")!;
const statusEl = document.getElementById("status")!;
const infoEl = document.getElementById("info")!;
const table = document.getElementById("results") as HTMLTableElement;
const flash = document.getElementById("flash")!;
const flashLabel = flash.querySelector(".label") as HTMLElement;
const guideEl = document.getElementById("guide")!;
const benchButton = document.getElementById("bench") as HTMLButtonElement;
const latencyButton = document.getElementById("latency") as HTMLButtonElement;

const STEP1 = "Step 1: hold the phone's back camera 25–40 cm from this screen, then click “1 · Start latency test”";
const STEP2 = "Step 2: phone at chest height (landscape), click “2 · Start benchmark”, then step back 1.5–2 m";

let deviceIdPromise: Promise<string | undefined> | null = null;
let preview: MediaStream | null = null;
const finished: { latency?: unknown; bench?: unknown } = {};

declare global {
  interface Window {
    __results?: unknown;
    __done?: boolean;
    __log?: string[];
  }
}
window.__log = [];

function log(message: string) {
  statusEl.textContent = message;
  window.__log!.push(`${new Date().toISOString()} ${message}`);
}

function stats(values: number[]): Stats {
  if (!values.length) return { avg: 0, p95: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  const avg = values.reduce((a, b) => a + b, 0) / values.length;
  return { avg: round(avg), p95: round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]) };
}

function round(value: number) {
  return Math.round(value * 10) / 10;
}

function stddev(values: number[]) {
  if (values.length < 2) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length);
}

async function cameraDeviceId(): Promise<string | undefined> {
  const probe = await navigator.mediaDevices.getUserMedia({ video: true });
  probe.getTracks().forEach((t) => t.stop());
  const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
  infoEl.textContent = `Cameras: ${devices.map((d) => d.label || d.deviceId).join(", ")}`;
  return (devices.find((d) => /oppo|loopback|dummy/i.test(d.label)) ?? devices[0])?.deviceId;
}

async function openCamera(deviceId: string | undefined, width: number, height: number) {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: {
      deviceId: deviceId ? { exact: deviceId } : undefined,
      width: { ideal: width },
      height: { ideal: height },
      frameRate: { ideal: 30 },
    },
    audio: false,
  });
  video.srcObject = stream;
  await video.play();
  const settings = stream.getVideoTracks()[0].getSettings();
  return { stream, size: `${settings.width}x${settings.height}@${settings.frameRate}` };
}

function closeCamera(stream: MediaStream) {
  stream.getTracks().forEach((t) => t.stop());
  video.srcObject = null;
}

let fileset: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>> | null = null;

async function runConfig(config: Config, deviceId: string | undefined): Promise<Result> {
  fileset ??= await FilesetResolver.forVisionTasks("/wasm");
  const taskCanvas = document.createElement("canvas");
  const gl = taskCanvas.getContext("webgl2");

  const pose = config.pose
    ? await PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODELS[config.pose], delegate: config.delegate },
        runningMode: "VIDEO",
        numPoses: 1,
        canvas: taskCanvas,
      })
    : null;
  const seg = config.seg
    ? await ImageSegmenter.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODELS[config.seg], delegate: config.delegate },
        runningMode: "VIDEO",
        outputConfidenceMasks: true,
        outputCategoryMask: false,
        canvas: taskCanvas,
      })
    : null;
  const hands = config.hands
    ? await HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODELS.hands, delegate: config.delegate },
        runningMode: "VIDEO",
        numHands: 2,
        canvas: taskCanvas,
      })
    : null;

  const { stream, size } = await openCamera(deviceId, config.width, config.height);
  const drawing = new DrawingUtils(ctx);

  const frameTimes: number[] = [];
  const poseTimes: number[] = [];
  const segTimes: number[] = [];
  const handTimes: number[] = [];
  const intervals: number[] = [];
  let processed = 0;
  let found = 0;
  let lastTimestamp = 0;
  let lastNow = 0;
  let startFrames = 0;
  let endFrames = 0;

  const start = performance.now();
  const measureStart = start + WARMUP_MS;
  const end = measureStart + MEASURE_MS;

  await new Promise<void>((resolve) => {
    const onFrame = (now: number, meta: VideoFrameCallbackMetadata) => {
      const measuring = now >= measureStart;
      if (measuring && !startFrames) startFrames = meta.presentedFrames;
      if (now >= end) {
        endFrames = meta.presentedFrames;
        resolve();
        return;
      }
      const timestamp = Math.max(lastTimestamp + 1, Math.round(performance.now()));
      lastTimestamp = timestamp;
      const t0 = performance.now();
      const poseResult = pose?.detectForVideo(video, timestamp);
      const t1 = performance.now();
      if (seg) {
        const result = seg.segmentForVideo(video, timestamp);
        result.confidenceMasks?.[0]?.getAsWebGLTexture();
        result.close();
      }
      const t2 = performance.now();
      const handResult = hands?.detectForVideo(video, timestamp);
      gl?.finish();
      const t3 = performance.now();

      ctx.drawImage(video, 0, 0, view.width, view.height);
      for (const landmarks of poseResult?.landmarks ?? []) {
        drawing.drawConnectors(landmarks, PoseLandmarker.POSE_CONNECTIONS, { color: "#4ade80", lineWidth: 3 });
        drawing.drawLandmarks(landmarks, { color: "#f97316", radius: 3 });
      }
      for (const landmarks of handResult?.landmarks ?? []) {
        drawing.drawLandmarks(landmarks, { color: "#60a5fa", radius: 2 });
      }

      if (measuring) {
        processed++;
        if (poseResult?.landmarks.length) found++;
        frameTimes.push(t3 - t0);
        if (pose) poseTimes.push(t1 - t0);
        if (seg) segTimes.push(t2 - t1);
        if (hands) handTimes.push(t3 - t2);
        if (lastNow) intervals.push(now - lastNow);
      }
      lastNow = now;
      video.requestVideoFrameCallback(onFrame);
    };
    video.requestVideoFrameCallback(onFrame);
  });

  closeCamera(stream);
  pose?.close();
  seg?.close();
  hands?.close();

  const seconds = MEASURE_MS / 1000;
  return {
    name: config.name,
    actualSize: size,
    cameraFps: round((endFrames - startFrames) / seconds),
    processedFps: round(processed / seconds),
    poseFoundRate: pose ? round((found / Math.max(1, processed)) * 100) : null,
    frameMs: stats(frameTimes),
    poseMs: pose ? stats(poseTimes) : null,
    segMs: seg ? stats(segTimes) : null,
    handsMs: hands ? stats(handTimes) : null,
    intervalJitterMs: round(stddev(intervals)),
  };
}

function renderResults(results: Result[]) {
  const fmt = (s: Stats | null) => (s ? `${s.avg} / ${s.p95}` : "–");
  table.innerHTML =
    "<tr><th>Config</th><th>Cam fps</th><th>Proc fps</th><th>Pose %</th><th>Frame ms avg/p95</th><th>Pose</th><th>Seg</th><th>Hands</th></tr>" +
    results
      .map(
        (r) =>
          `<tr><td>${r.name}<br><small>${r.actualSize}</small></td><td>${r.cameraFps}</td><td>${r.processedFps}</td><td>${r.poseFoundRate ?? "–"}</td><td>${fmt(r.frameMs)}</td><td>${fmt(r.poseMs)}</td><td>${fmt(r.segMs)}</td><td>${fmt(r.handsMs)}</td></tr>`,
      )
      .join("");
}

function gpuInfo() {
  const gl = document.createElement("canvas").getContext("webgl2");
  if (!gl) return "WebGL2 unavailable";
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  return ext ? `${gl.getParameter(ext.UNMASKED_VENDOR_WEBGL)} | ${gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)}` : String(gl.getParameter(gl.RENDERER));
}

async function runBenchmark() {
  const deviceId = await (deviceIdPromise ??= cameraDeviceId());
  const gpu = gpuInfo();
  const results: Result[] = [];
  const only = new URLSearchParams(location.search).get("only");
  const configs = only ? only.split(",").map((i) => CONFIGS[Number(i)]) : CONFIGS;
  for (const [i, config] of configs.entries()) {
    log(`(${i + 1}/${configs.length}) ${config.name}`);
    try {
      results.push(await runConfig(config, deviceId));
    } catch (error) {
      log(`${config.name} failed: ${error}`);
    }
    renderResults(results);
  }
  log("Benchmark done");
  return { gpu, camera: infoEl.textContent, userAgent: navigator.userAgent, results };
}

async function runLatency(cycles = 20) {
  const deviceId = await (deviceIdPromise ??= cameraDeviceId());
  const { stream } = await openCamera(deviceId, 1280, 720);
  const probe = document.createElement("canvas");
  probe.width = 32;
  probe.height = 18;
  const probeCtx = probe.getContext("2d", { willReadFrequently: true })!;

  flash.style.display = "block";
  await document.documentElement.requestFullscreen?.().catch(() => undefined);

  let white = false;
  let toggledAt = 0;
  let detectedForToggle = true;
  let min = 255;
  let max = 0;
  let calibrated = false;
  const latencies: number[] = [];
  const luminances: number[] = [];

  const toggle = () =>
    requestAnimationFrame((ts) => {
      white = !white;
      flash.style.background = white ? "#fff" : "#000";
      toggledAt = ts;
      detectedForToggle = false;
    });

  const onFrame = (now: number) => {
    probeCtx.drawImage(video, 0, 0, probe.width, probe.height);
    const { data } = probeCtx.getImageData(8, 4, 16, 10);
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const luma = sum / (data.length / 4);
    luminances.push(luma);
    min = Math.min(min, luma);
    max = Math.max(max, luma);
    if (calibrated && !detectedForToggle) {
      const mid = (min + max) / 2;
      if ((white && luma > mid) || (!white && luma < mid)) {
        latencies.push(now - toggledAt);
        detectedForToggle = true;
      }
    }
    if (latencies.length < cycles) video.requestVideoFrameCallback(onFrame);
  };
  video.requestVideoFrameCallback(onFrame);

  log("Calibrating: point the phone camera at this screen");
  flashLabel.textContent = "Calibrating… point the phone camera at this screen";
  for (let i = 0; i < 4; i++) {
    toggle();
    await new Promise((r) => setTimeout(r, 1000));
  }
  const contrast = max - min;
  calibrated = true;
  const deadline = performance.now() + (cycles + 10) * 1000;
  while (latencies.length < cycles && performance.now() < deadline) {
    flashLabel.textContent = `Measuring ${latencies.length}/${cycles} · contrast ${Math.round(contrast)}`;
    toggle();
    await new Promise((r) => setTimeout(r, 1000));
  }

  flash.style.display = "none";
  await document.exitFullscreen?.().catch(() => undefined);
  closeCamera(stream);
  const sorted = [...latencies].sort((a, b) => a - b);
  const pick = (q: number) => round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0);
  const results = {
    samples: latencies.map(round),
    count: latencies.length,
    contrast: round(contrast),
    median: pick(0.5),
    p90: pick(0.9),
    min: round(sorted[0] ?? 0),
    max: round(sorted[sorted.length - 1] ?? 0),
  };
  table.innerHTML = `<tr><td><pre>${JSON.stringify(results, null, 2)}</pre></td></tr>`;
  log(contrast < 40 ? "Latency done — low contrast, camera may not see the screen" : "Latency done");
  return results;
}

async function startPreview() {
  preview = (await openCamera(await (deviceIdPromise ??= cameraDeviceId()), 1280, 720)).stream;
  const draw = () => {
    if (!preview) return;
    ctx.drawImage(video, 0, 0, view.width, view.height);
    video.requestVideoFrameCallback(draw);
  };
  video.requestVideoFrameCallback(draw);
}

function stopPreview() {
  if (preview) closeCamera(preview);
  preview = null;
}

async function countdown(seconds: number, text: string) {
  for (let s = seconds; s > 0; s--) {
    guideEl.textContent = `${text} · starting in ${s}`;
    await new Promise((r) => setTimeout(r, 1000));
  }
}

async function guided(kind: "latency" | "bench") {
  benchButton.disabled = latencyButton.disabled = true;
  if (kind === "latency") {
    await countdown(10, "Keep the phone's back camera on this screen");
    stopPreview();
    const result = await runLatency();
    if (result.contrast >= 40) finished.latency = result;
  } else {
    await countdown(20, "Step back 1.5–2 m and face the camera");
    stopPreview();
    guideEl.textContent = "Stay in frame and move your arms a little until it says done";
    finished.bench = await runBenchmark();
  }
  if (finished.latency && finished.bench) {
    guideEl.textContent = "All done ✔ Leave the phone where it is";
    window.__results = finished;
    window.__done = true;
    return;
  }
  await startPreview();
  guideEl.textContent = finished.latency
    ? STEP2
    : kind === "latency"
      ? `The camera did not see the screen. ${STEP1}`
      : STEP1;
  benchButton.disabled = latencyButton.disabled = false;
}

benchButton.onclick = () => void guided("bench");
latencyButton.onclick = () => void guided("latency");

const finish = (results: unknown) => {
  window.__results = results;
  window.__done = true;
};
const mode = new URLSearchParams(location.search).get("auto");
if (mode === "bench") void runBenchmark().then(finish);
else if (mode === "latency") void runLatency().then(finish);
else void startPreview().then(() => (guideEl.textContent = STEP1));
