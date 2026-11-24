export const CAMERA = {
  labelPattern: /oppo|loopback|dummy|fake/i,
  width: 1280,
  height: 720,
  fps: 30,
  stallMs: 2000,
  retryMs: 3000,
  openTimeoutMs: 8000,
};

export const MODELS = {
  pose: "/models/pose_landmarker_full.task",
  segmenter: "/models/selfie_segmenter.tflite",
};

// One Euro filter on keypoints in 1920×1080 display pixels.
export const SMOOTHING = {
  minCutoff: 0.8,
  beta: 0.007,
  dCutoff: 1.0,
};

export const FRAMING = {
  minVisibility: 0.5,
  edgeMargin: 0.02,
  tooFarShoulderRatio: 0.08,
  tooCloseShoulderRatio: 0.32,
  sidewaysRatio: 0.4,
  enterMs: 150,
  leaveMs: 400,
};

export const PRESENCE = {
  maskEveryNFrames: 6,
};
