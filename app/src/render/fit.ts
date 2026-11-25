import { L_HIP, L_SHOULDER, R_HIP, R_SHOULDER, type State } from "../body-state";
import { FIT } from "../config";
import type { Garment } from "../garment";
import type { Layers } from "../garment-layers";
import { contentRect, type Rect } from "./bounds";
import type { Fit, LayerMesh, MeshLayer } from "./types";

const MOUTH_L = 9;
const MOUTH_R = 10;
const L_ELBOW = 13;
const R_ELBOW = 14;
const TORSO_GRID = [8, 10] as const;
const SLEEVE_GRID = [8, 8] as const;
const PART_GRID = [4, 4] as const;
// Beyond this the arm has gone round; restart the sleeve angle from the shortest turn.
const MAX_TURN = 1.2 * Math.PI;
// Least share of the garment's height above the shoulder line kept under a bowed head.
const MIN_NECK = 0.25;

// Four corners [x, y] in the order shoulderRight, shoulderLeft, hemLeft, hemRight: bilinear (u, v) = (0, 0), (1, 0),
// (1, 1), (0, 1). The wearer's right is on the image left in both the garment photo and the camera image.
type Quad = Float64Array;

type Part = { mesh: LayerMesh; quadUv: Float32Array };

type Sleeve = Part & {
  source: Float32Array;
  shoulderX: number;
  shoulderY: number;
  seamX: number;
  seamY: number;
  outward: number;
  joint: number;
  elbow: number;
  corner: number;
  endU: number;
  endV: number;
  length: number;
  turn: number;
  raised: boolean;
};

const SIDES = [
  { layer: "sleeveRight", shoulder: "shoulderRight", armpit: "armpitRight", end: "sleeveEndRight", joint: R_SHOULDER, elbow: R_ELBOW, corner: 0, outward: 1 },
  { layer: "sleeveLeft", shoulder: "shoulderLeft", armpit: "armpitLeft", end: "sleeveEndLeft", joint: L_SHOULDER, elbow: L_ELBOW, corner: 2, outward: -1 },
] as const;

const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);

function smoothstep(a: number, b: number, x: number) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

function wrapAngle(a: number) {
  return a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
}

function bilinearX(q: Quad, u: number, v: number) {
  return (1 - v) * ((1 - u) * q[0] + u * q[2]) + v * ((1 - u) * q[6] + u * q[4]);
}

function bilinearY(q: Quad, u: number, v: number) {
  return (1 - v) * ((1 - u) * q[1] + u * q[3]) + v * ((1 - u) * q[7] + u * q[5]);
}

// Newton's method; also extrapolates for points outside the quad.
function inverseBilinear(q: Quad, x: number, y: number, out: Float32Array, i: number) {
  let u = 0.5;
  let v = 0.5;
  for (let n = 0; n < 20; n++) {
    const ex = bilinearX(q, u, v) - x;
    const ey = bilinearY(q, u, v) - y;
    const ux = (1 - v) * (q[2] - q[0]) + v * (q[4] - q[6]);
    const uy = (1 - v) * (q[3] - q[1]) + v * (q[5] - q[7]);
    const vx = (1 - u) * (q[6] - q[0]) + u * (q[4] - q[2]);
    const vy = (1 - u) * (q[7] - q[1]) + u * (q[5] - q[3]);
    const det = ux * vy - vx * uy;
    u -= (ex * vy - vx * ey) / det;
    v -= (ux * ey - uy * ex) / det;
  }
  out[i] = u;
  out[i + 1] = v;
}

// A grid over the layer's visible box. UVs span the box, which is exactly the renderer's cropped texture.
function grid(layer: MeshLayer, rect: Rect, [nx, ny]: readonly [number, number], garmentQuad: Quad) {
  const count = (nx + 1) * (ny + 1);
  const uvs = new Float32Array(count * 2);
  const source = new Float32Array(count * 2);
  const quadUv = new Float32Array(count * 2);
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const k = 2 * (j * (nx + 1) + i);
      uvs[k] = i / nx;
      uvs[k + 1] = j / ny;
      source[k] = rect.x + uvs[k] * rect.width;
      source[k + 1] = rect.y + uvs[k + 1] * rect.height;
      inverseBilinear(garmentQuad, source[k], source[k + 1], quadUv, k);
    }
  }
  const indices = new Uint16Array(nx * ny * 6);
  for (let j = 0, n = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++, n += 6) {
      const a = j * (nx + 1) + i;
      const b = a + nx + 1;
      indices[n] = a;
      indices[n + 1] = a + 1;
      indices[n + 2] = b;
      indices[n + 3] = a + 1;
      indices[n + 4] = b + 1;
      indices[n + 5] = b;
    }
  }
  const mesh: LayerMesh = { layer, positions: new Float32Array(count * 2), uvs, indices, vertexCount: count, indexCount: indices.length };
  return { mesh, quadUv, source };
}

// Lying flat, a garment's neck stands higher above its shoulder seams than it does worn, and the inside back of the
// collar shows above the neck points. Shortens the part above the shoulder line (v < 0).
function lowerNeck(quadUv: Float32Array, neckV: number) {
  for (let k = 1; k < quadUv.length; k += 2) {
    const v = quadUv[k];
    if (v >= 0) continue;
    quadUv[k] = v >= neckV ? v * FIT.neckRise : neckV * FIT.neckRise + (v - neckV) * FIT.aboveNeck;
  }
}

// Maps the garment onto the smoothed landmarks: the torso quad (shoulder seams, hem corners) onto a body quad, the
// rest of the torso, hood and collar by extending that warp, and each sleeve bent from the torso warp at its seam
// to a turn about the shoulder that follows the upper arm.
export class Fitter {
  readonly fit: Fit = { visible: false, alpha: 0, meshes: [] };
  private torso: Part | null = null;
  private hood: Part | null = null;
  private collar: Part | null = null;
  private sleeves: Sleeve[] = [];
  private readonly body: Quad = new Float64Array(8);
  private garmentSpan = 1;
  private hemRatio = 1;
  // Highest torso/collar point in quad coordinates (v < 0 is above the shoulder line), and this frame's squash of
  // everything above the shoulder line so it stays under the chin.
  private topV = 0;
  private neckScale = 1;
  private placed = false;
  private lastMs = 0;
  private sinceTracked = Infinity;

  setGarment(garment: Garment, layers: Layers) {
    const a = garment.anchors;
    const { shoulderRight: sr, shoulderLeft: sl, hemLeft: hl, hemRight: hr } = a;
    if (!sr || !sl || !hl || !hr) throw new Error(`${garment.id}: shoulder and hem anchors are required`);
    const quad = Float64Array.of(sr[0], sr[1], sl[0], sl[1], hl[0], hl[1], hr[0], hr[1]);
    let neckV = 0;
    if (a.neckLeft && a.neckRight) {
      const neck = new Float32Array(4);
      inverseBilinear(quad, a.neckLeft[0], a.neckLeft[1], neck, 0);
      inverseBilinear(quad, a.neckRight[0], a.neckRight[1], neck, 2);
      neckV = Math.min(0, (neck[1] + neck[3]) / 2);
    }
    const part = (layer: MeshLayer, size: readonly [number, number]) => {
      const canvas = layers[layer];
      const rect = canvas ? contentRect(canvas) : null;
      if (!rect) return null;
      const g = grid(layer, rect, size, quad);
      if (layer !== "hood") lowerNeck(g.quadUv, neckV);
      return g;
    };
    const torso = part("torso", TORSO_GRID);
    if (!torso) throw new Error(`${garment.id}: the torso layer is empty`);

    const sleeves: Sleeve[] = [];
    for (const side of SIDES) {
      const g = part(side.layer, SLEEVE_GRID);
      const shoulder = a[side.shoulder];
      const armpit = a[side.armpit];
      const end = a[side.end];
      if (!g || !shoulder || !armpit || !end) continue;
      const length = Math.hypot(end[0] - shoulder[0], end[1] - shoulder[1]);
      const endUv = new Float32Array(2);
      inverseBilinear(quad, end[0], end[1], endUv, 0);
      sleeves.push({
        mesh: g.mesh,
        quadUv: g.quadUv,
        source: g.source,
        shoulderX: shoulder[0],
        shoulderY: shoulder[1],
        seamX: armpit[0] - shoulder[0],
        seamY: armpit[1] - shoulder[1],
        outward: side.outward,
        joint: side.joint,
        elbow: side.elbow,
        corner: side.corner,
        endU: endUv[0],
        endV: endUv[1],
        length,
        turn: 0,
        raised: false,
      });
    }

    this.torso = torso;
    this.hood = part("hood", PART_GRID);
    this.collar = part("collar", PART_GRID);
    this.sleeves = sleeves;
    this.garmentSpan = Math.hypot(sl[0] - sr[0], sl[1] - sr[1]);
    this.hemRatio = Math.hypot(hl[0] - hr[0], hl[1] - hr[1]) / this.garmentSpan;
    this.topV = 0;
    for (const uv of [torso.quadUv, this.collar?.quadUv]) for (let k = 1; uv && k < uv.length; k += 2) this.topV = Math.min(this.topV, uv[k]);
    this.fit.meshes = [torso.mesh, ...sleeves.map((s) => s.mesh)];
    if (this.hood) this.fit.meshes.push(this.hood.mesh);
    if (this.collar) this.fit.meshes.push(this.collar.mesh);
  }

  // `points` are the smoothed landmarks in canvas pixels. Allocation-free.
  update(points: Float32Array, state: State, timeMs: number, show: boolean): Fit {
    const fit = this.fit;
    const dt = this.lastMs ? clamp(timeMs - this.lastMs, 0, 100) : 0;
    this.lastMs = timeMs;
    this.sinceTracked = state === "tracked" ? 0 : this.sinceTracked + dt;
    if (this.torso && this.place(points)) this.placed = true;
    const want = show && this.placed && (state === "tracked" || (state === "partial" && this.sinceTracked < FIT.partialGraceMs));
    fit.alpha = clamp(fit.alpha + (want ? dt / FIT.fadeInMs : -dt / FIT.fadeOutMs), 0, 1);
    fit.visible = this.placed && fit.alpha > 0;
    return fit;
  }

  private place(p: Float32Array) {
    const q = this.body;
    const lx = p[2 * L_SHOULDER];
    const ly = p[2 * L_SHOULDER + 1];
    const rx = p[2 * R_SHOULDER];
    const ry = p[2 * R_SHOULDER + 1];
    const mx = (lx + rx) / 2;
    const my = (ly + ry) / 2;
    const hx = (p[2 * L_HIP] + p[2 * R_HIP]) / 2;
    const hy = (p[2 * L_HIP + 1] + p[2 * R_HIP + 1]) / 2;
    const sw = Math.hypot(lx - rx, ly - ry);
    const tl = Math.hypot(hx - mx, hy - my);
    if (sw < 1 || tl < 1) return false;
    // Across the shoulders towards the wearer's left, and down the torso.
    const ax = (lx - rx) / sw;
    const ay = (ly - ry) / sw;
    const dx = (hx - mx) / tl;
    const dy = (hy - my) / tl;

    const out = FIT.shoulderOut * sw;
    const up = FIT.shoulderUp * sw;
    q[0] = rx - ax * out - dx * up;
    q[1] = ry - ay * out - dy * up;
    q[2] = lx + ax * out - dx * up;
    q[3] = ly + ay * out - dy * up;

    const span = Math.hypot(q[2] - q[0], q[3] - q[1]);
    let hipX = p[2 * L_HIP] - p[2 * R_HIP];
    let hipY = p[2 * L_HIP + 1] - p[2 * R_HIP + 1];
    const hipW = Math.hypot(hipX, hipY);
    if (hipW < 1) {
      hipX = ax;
      hipY = ay;
    } else {
      hipX /= hipW;
      hipY /= hipW;
    }
    const half = 0.5 * span * this.hemRatio * FIT.hemScale;
    const cx = hx + dx * FIT.hemDown * tl;
    const cy = hy + dy * FIT.hemDown * tl;
    q[4] = cx + hipX * half;
    q[5] = cy + hipY * half;
    q[6] = cx - hipX * half;
    q[7] = cy - hipY * half;

    const topX = (q[0] + q[2]) / 2;
    const topY = (q[1] + q[3]) / 2;
    const above = -this.topV * Math.hypot((q[4] + q[6]) / 2 - topX, (q[5] + q[7]) / 2 - topY);
    const mouthX = (p[2 * MOUTH_L] + p[2 * MOUTH_R]) / 2;
    const mouthY = (p[2 * MOUTH_L + 1] + p[2 * MOUTH_R + 1]) / 2;
    const room = -((mouthX - topX) * dx + (mouthY - topY) * dy) - FIT.chinGap * sw;
    this.neckScale = above > 0 ? clamp(room / above, MIN_NECK, 1) : 1;

    this.warp(this.torso!);
    if (this.hood) this.warp(this.hood, 1);
    if (this.collar) this.warp(this.collar);
    const scale = span / this.garmentSpan;
    for (let i = 0; i < this.sleeves.length; i++) this.placeSleeve(this.sleeves[i], p, sw, dx, dy, scale);
    this.order();
    return true;
  }

  private warp(part: Part, neckScale = this.neckScale) {
    const q = this.body;
    const pos = part.mesh.positions;
    const uv = part.quadUv;
    for (let k = 0; k < pos.length; k += 2) {
      const v = uv[k + 1] < 0 ? uv[k + 1] * neckScale : uv[k + 1];
      pos[k] = bilinearX(q, uv[k], v);
      pos[k + 1] = bilinearY(q, uv[k], v);
    }
  }

  // The torso warp, then each vertex turned about the shoulder seam by a share of the angle between the garment's
  // shoulder→sleeveEnd and the body's shoulder→elbow, and scaled to the garment's sleeve length. The share grows with
  // the distance from the attached part of the shoulder→armpit seam, which shrinks to the shoulder point as the turn
  // grows: a sleeve bends off its seam for small turns and swings about the shoulder for large ones (raised arm, or
  // an arm hanging close to the body when the photo's sleeve sticks out).
  private placeSleeve(s: Sleeve, p: Float32Array, sw: number, downX: number, downY: number, scale: number) {
    this.warp(s);
    const q = this.body;
    const ox = q[s.corner];
    const oy = q[s.corner + 1];
    const rx = bilinearX(q, s.endU, s.endV) - ox;
    const ry = bilinearY(q, s.endU, s.endV) - oy;
    const ex = p[2 * s.elbow];
    const ey = p[2 * s.elbow + 1];
    const ax = ex - ox;
    const ay = ey - oy;
    const rest = Math.hypot(rx, ry);
    if (rest < 1) return;
    if (Math.hypot(ax, ay) >= FIT.minArm * sw) {
      const raw = Math.atan2(rx * ay - ry * ax, rx * ax + ry * ay);
      s.turn += wrapAngle(raw - s.turn);
      if (Math.abs(s.turn) > MAX_TURN) s.turn = raw;
    }
    // A sleeve flares out from an arm hanging close to the body rather than folding onto the torso.
    const turn = s.turn * s.outward < -FIT.maxInward ? -FIT.maxInward * s.outward : s.turn;
    const stretch = clamp((scale * s.length) / rest, 0.6, 1.6);
    const lift = -((ex - p[2 * s.joint]) * downX + (ey - p[2 * s.joint + 1]) * downY) / sw;
    s.raised = lift > FIT.raised + (s.raised ? -FIT.raisedHysteresis : FIT.raisedHysteresis);

    const attach = FIT.sleeveSeam * (1 - smoothstep(FIT.detachStart, FIT.detachEnd, Math.abs(turn)));
    const sx = s.seamX * attach;
    const sy = s.seamY * attach;
    const seam2 = sx * sx + sy * sy;
    const pos = s.mesh.positions;
    const src = s.source;
    for (let i = 0; i < s.mesh.vertexCount; i++) {
      const px = src[2 * i] - s.shoulderX;
      const py = src[2 * i + 1] - s.shoulderY;
      const t = seam2 > 0 ? clamp((px * sx + py * sy) / seam2, 0, 1) : 0;
      const w = smoothstep(FIT.bendStart, FIT.bendEnd, Math.hypot(px - t * sx, py - t * sy) / s.length);
      if (w === 0) continue;
      const m = 1 + (stretch - 1) * w;
      const c = Math.cos(turn * w) * m;
      const sn = Math.sin(turn * w) * m;
      const x = pos[2 * i] - ox;
      const y = pos[2 * i + 1] - oy;
      pos[2 * i] = ox + c * x - sn * y;
      pos[2 * i + 1] = oy + sn * x + c * y;
    }
  }

  // Back to front: hood, raised sleeves, torso, collar, lowered sleeves.
  private order() {
    const meshes = this.fit.meshes;
    let n = 0;
    if (this.hood) meshes[n++] = this.hood.mesh;
    for (let i = 0; i < this.sleeves.length; i++) if (this.sleeves[i].raised) meshes[n++] = this.sleeves[i].mesh;
    meshes[n++] = this.torso!.mesh;
    if (this.collar) meshes[n++] = this.collar.mesh;
    for (let i = 0; i < this.sleeves.length; i++) if (!this.sleeves[i].raised) meshes[n++] = this.sleeves[i].mesh;
  }
}
