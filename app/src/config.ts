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

// Garment fitting (render/fit.ts). sw = body shoulder width between the shoulder joints, tl = torso length from the
// shoulder midpoint to the hip midpoint.
export const FIT = {
  // The garment's shoulder seam sits outside and above the joint.
  shoulderOut: 0.12, // sw
  shoulderUp: 0.14, // sw
  hemDown: 0.1, // tl below the hip joints
  // Hem width = garment shoulder span on the body × the garment's own hem/shoulder ratio × hemScale.
  hemScale: 0.9,
  // A sleeve follows the torso on the attached share of its shoulder→armpit seam and turns fully with the arm from
  // bendEnd sleeve lengths away from it. The attached share falls from sleeveSeam to 0 as the arm's turn away from
  // the garment's own sleeve angle grows from detachStart to detachEnd (radians).
  sleeveSeam: 1,
  bendStart: 0.05,
  bendEnd: 0.45,
  detachStart: 0.5,
  detachEnd: 1.4,
  // Largest turn towards the body (radians).
  maxInward: 0.7,
  // Share of the garment's height kept between its shoulder line and neck points, and above the neck points (stand-up
  // collars, the inside back of the neck).
  neckRise: 0.6,
  aboveNeck: 0.4,
  // The garment top stays this far below the mouth; a bowed head squashes the part above the shoulder line.
  chinGap: 0.25, // sw
  // Elbow nearer than this to the shoulder (arm pointing at the camera) keeps the last sleeve angle.
  minArm: 0.15, // sw
  // Elbow above the shoulder line by more than this puts the sleeve behind the torso.
  raised: 0, // sw
  raisedHysteresis: 0.05, // sw
  fadeInMs: 250,
  fadeOutMs: 400,
  // Keep drawing through short "partial" moments.
  partialGraceMs: 1000,
};

// Realistic mode: Decart's cloud Lucy virtual try-on, billed per second while the camera streams to it.
export const REALISTIC = {
  model: "lucy-vton-3.6",
  dollarsPerSecond: 0.02,
  // Disconnect once nobody has been in frame this long; reconnect when someone is tracked again.
  absentMs: 15_000,
  // Continuous streaming stops here until R is pressed again. Also the token's server-side session limit (+ margin).
  maxStreamMs: 10 * 60_000,
  // Decart's own prompt enhancer rewrites our short garment.json description.
  enhancePrompt: true,
  // Garment reference: the cutout centered on a white square of this size.
  imageSize: 1024,
  connectAttempts: 3,
  retryMs: 3000,
  messageMs: 10_000,
} as const;

// 3D try-on (src/three/). Metres are in the model's canonical frame (model-meta.ts); "span" is the body's
// shoulder-joint span (landmarks 11–12).
export const TRY_ON_3D = {
  // Garment shoulder seam span over the body's shoulder-joint span: sets the model's scale. A garment whose hem
  // would then end above the hip joints is scaled up to reach them, by at most maxUpscale.
  seamOverJoint: 1.3,
  maxUpscale: 1.15,
  // The rig's shoulder joint sits this far below the seam's outer end (spans), like FIT.shoulderUp.
  jointDown: 0.14,
  // Body shoulder-joint to hip-joint length (spans) the garment is fitted for (measured on the test clips), the
  // lengthwise torso stretch allowed for other proportions, and where between hips and shoulders the hips/chest
  // weights blend.
  torsoLength: 1.75,
  minTorsoStretch: 0.85,
  maxTorsoStretch: 1.2,
  waist: 0.35,
  // Share of the landmarks' forward/back lean applied to the torso.
  pitchGain: 0.7,
  // Skin weight blends (metres): either side of the armhole, around the elbow, around the waist.
  armholeBlend: 0.05,
  elbowBlend: 0.06,
  waistBlend: 0.15,
  // Sleeves stretch lengthwise so the elbow and cuff reach the body's elbow and wrist, within these limits.
  minStretch: 0.7,
  maxStretch: 1.4,
  // Depth-only stand-ins for the body inside the garment, as a share of its inner size, and for the head and
  // neck (spans).
  inset: 0.85,
  headWidth: 0.45,
  neckRadius: 0.16,
  // Arms and hands follow landmarks seen at least this well; otherwise they keep their last direction.
  minVisibility: 0.3,
  // A hand more than this far behind the shoulders (spans) is behind the body and not drawn over the garment.
  handBehind: 0.15,
  // Canvas resolution share for the 3D render (CSS scales it up).
  renderScale: 2 / 3,
} as const;
