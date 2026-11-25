import type { AnchorName, Garment, Point } from "../garment";
import type { Layers } from "../garment-layers";

// Canvas transform [a, b, c, d, e, f]: x' = a·x + c·y + e, y' = b·x + d·y + f.
type Matrix = [number, number, number, number, number, number];
type Arm = { shoulder: Point; elbow: Point; wrist: Point };

const WIDTH = 520;
const HEIGHT = 560;
const SHOULDER_W = 120;
const BODY_COLOR = "#454b58";
const JOINT_COLOR = "#4ade80";
// Share of a raised sleeve's turn that drags the torso's armpit along, so the side stretches instead of opening a gap.
const ARMPIT_FOLLOW = 0.3;

const TORSO: AnchorName[] = [
  "neckCenter",
  "neckLeft",
  "neckRight",
  "shoulderLeft",
  "shoulderRight",
  "armpitLeft",
  "armpitRight",
  "hemLeft",
  "hemRight",
];
// Mesh vertices (image left = wearer's right): the torso anchors; the chest center and two inner chest points on the
// armpit line; the hem center; waist points on each side; then a frame around the whole image. The inner and waist
// points stay put, so a moving armpit only stretches the upper sides, not the print in the middle.
const [NC, NL, NR, SL, SR, AL, AR, HL, HR, C, IL, IR, HC, WL, WR, TL, TM, TR, MR, BR, BM, BL, ML] = [...Array(23).keys()];
const TRIANGLES = [
  [SR, AR, IR], [SR, IR, NR], [NR, IR, C], [NR, C, NC], [NC, C, NL], [NL, C, IL], [NL, IL, SL], [SL, IL, AL],
  [AR, WR, IR], [IR, WR, HR], [IR, HR, HC], [IR, HC, C], [C, HC, IL], [IL, HC, HL], [IL, HL, WL], [IL, WL, AL],
  [ML, TL, SR], [TL, SR, NR], [TL, TM, NR], [TM, NR, NC], [TM, NC, NL], [TM, TR, NL], [TR, NL, SL], [TR, MR, SL],
  [MR, SL, AL], [MR, AL, WL], [MR, WL, HL], [MR, BR, HL], [BR, BM, HL], [BM, HL, HC], [BM, HC, HR], [BM, BL, HR],
  [BL, ML, HR], [ML, HR, WR], [ML, WR, AR], [ML, AR, SR],
];

const SIDES = [
  { layer: "sleeveLeft", shoulder: "shoulderLeft", end: "sleeveEndLeft", armpit: AL, arm: "left", outward: -1 },
  { layer: "sleeveRight", shoulder: "shoulderRight", end: "sleeveEndRight", armpit: AR, arm: "right", outward: 1 },
] as const;

const sub = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]];
const lerp = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const mid = (a: Point, b: Point) => lerp(a, b, 0.5);
const len = (v: Point) => Math.hypot(v[0], v[1]);
const apply = (m: Matrix, [x, y]: Point): Point => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

function rotateAbout(p: Point, center: Point, angle: number): Point {
  const [x, y] = sub(p, center);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return [center[0] + cos * x - sin * y, center[1] + sin * x + cos * y];
}

// Rotation + uniform scale + translation taking f0 → t0 and f1 → t1.
function similarity(f0: Point, f1: Point, t0: Point, t1: Point): Matrix {
  const [fx, fy] = sub(f1, f0);
  const [tx, ty] = sub(t1, t0);
  const n = fx * fx + fy * fy;
  if (n === 0) return [1, 0, 0, 1, t0[0] - f0[0], t0[1] - f0[1]];
  const re = (tx * fx + ty * fy) / n;
  const im = (ty * fx - tx * fy) / n;
  return [re, im, -im, re, t0[0] - re * f0[0] + im * f0[1], t0[1] - im * f0[0] - re * f0[1]];
}

function affine(s0: Point, s1: Point, s2: Point, d0: Point, d1: Point, d2: Point): Matrix | null {
  const [x1, y1] = sub(s1, s0);
  const [x2, y2] = sub(s2, s0);
  const det = x1 * y2 - x2 * y1;
  if (Math.abs(det) < 1e-6) return null;
  const [u1, v1] = sub(d1, d0);
  const [u2, v2] = sub(d2, d0);
  const a = (u1 * y2 - u2 * y1) / det;
  const c = (u2 * x1 - u1 * x2) / det;
  const b = (v1 * y2 - v2 * y1) / det;
  const d = (v2 * x1 - v1 * x2) / det;
  return [a, b, c, d, d0[0] - a * s0[0] - c * s0[1], d0[1] - b * s0[0] - d * s0[1]];
}

// Front view, so the wearer's left is on the right of the canvas, as in the garment photo.
function skeleton(armDeg: number) {
  const cx = WIDTH / 2;
  const y = 150;
  const s = SHOULDER_W;
  const angle = (armDeg * Math.PI) / 180;
  const arm = (side: number): Arm => {
    const shoulder: Point = [cx + (side * s) / 2, y];
    const dx = side * Math.sin(angle);
    const dy = Math.cos(angle);
    const elbow: Point = [shoulder[0] + dx * 0.82 * s, shoulder[1] + dy * 0.82 * s];
    return { shoulder, elbow, wrist: [elbow[0] + dx * 0.68 * s, elbow[1] + dy * 0.68 * s] };
  };
  const leg = (side: number) => {
    const hip: Point = [cx + side * 0.36 * s, y + 1.3 * s];
    return [hip, [hip[0] + side * 0.03 * s, hip[1] + 1.05 * s], [hip[0] + side * 0.05 * s, hip[1] + 2.1 * s]] as Point[];
  };
  const headR = 0.27 * s;
  const head: Point = [cx, y - 0.62 * s];
  return { left: arm(1), right: arm(-1), legLeft: leg(1), legRight: leg(-1), head, headR, headTop: [cx, head[1] - headR] as Point };
}

type Skeleton = ReturnType<typeof skeleton>;

export class Preview {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly dpr = devicePixelRatio;

  constructor(canvas: HTMLCanvasElement) {
    canvas.width = WIDTH * this.dpr;
    canvas.height = HEIGHT * this.dpr;
    canvas.style.width = `${WIDTH}px`;
    canvas.style.height = `${HEIGHT}px`;
    this.ctx = canvas.getContext("2d")!;
  }

  render(garment: Garment | null, layers: Layers | null, armDeg: number) {
    const { ctx } = this;
    const sk = skeleton(armDeg);
    this.identity();
    ctx.fillStyle = "#101216";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.imageSmoothingQuality = "high";
    let note = "";
    if (!garment || !layers) {
      this.drawBody(sk);
    } else {
      note = this.drawGarment(garment, layers, sk);
    }
    this.drawJoints(sk);
    if (note) {
      this.identity();
      ctx.font = "14px system-ui, sans-serif";
      ctx.fillStyle = "#fbbf24";
      ctx.fillText(note, 12, HEIGHT - 14, WIDTH - 24);
    }
  }

  private drawGarment(g: Garment, layers: Layers, sk: Skeleton) {
    const a = g.anchors;
    if (!a.shoulderLeft || !a.shoulderRight) {
      this.drawBody(sk);
      return "Place both shoulder anchors to see the preview";
    }
    const body = similarity(a.shoulderRight, a.shoulderLeft, sk.right.shoulder, sk.left.shoulder);
    const scale = SHOULDER_W / len(sub(a.shoulderLeft, a.shoulderRight));
    const torsoMissing = TORSO.filter((n) => !a[n]);
    const src = torsoMissing.length ? [] : this.meshSource(g, layers.torso);
    const dst = src.map((p) => apply(body, p));

    const sleeves = SIDES.map((side) => {
      const canvas = layers[side.layer];
      const end = a[side.end];
      if (!canvas || !end) return null;
      const arm = sk[side.arm];
      const shoulder = a[side.shoulder]!;
      const target = g.sleeve === "full" ? arm.wrist : arm.elbow;
      const dir = sub(target, arm.shoulder);
      const length = g.sleeve === "full" ? len(dir) : scale * len(sub(end, shoulder));
      const tip: Point = [arm.shoulder[0] + (dir[0] / len(dir)) * length, arm.shoulder[1] + (dir[1] / len(dir)) * length];
      const rest = sub(apply(body, end), arm.shoulder);
      const turn = Math.atan2(rest[0] * dir[1] - rest[1] * dir[0], rest[0] * dir[0] + rest[1] * dir[1]);
      const raised = turn * side.outward > 0;
      if (dst.length && raised) dst[side.armpit] = rotateAbout(dst[side.armpit], arm.shoulder, turn * ARMPIT_FOLLOW);
      // A lowered sleeve hangs over the side of the torso; a raised one tucks its root behind the armpit.
      return { canvas, matrix: similarity(shoulder, end, arm.shoulder, tip), front: !raised };
    });

    if (layers.hood) {
      const hood =
        a.neckCenter && a.hoodTop
          ? similarity(a.neckCenter, a.hoodTop, apply(body, a.neckCenter), [sk.headTop[0], sk.headTop[1] - 0.08 * SHOULDER_W])
          : body;
      this.drawLayer(layers.hood, hood);
    }
    this.drawBody(sk);
    for (const sleeve of sleeves) if (sleeve && !sleeve.front) this.drawLayer(sleeve.canvas, sleeve.matrix);
    for (const layer of [layers.torso, layers.collar]) {
      if (!layer) continue;
      if (dst.length) this.drawMesh(layer, src, dst);
      else this.drawLayer(layer, body);
    }
    for (const sleeve of sleeves) if (sleeve?.front) this.drawLayer(sleeve.canvas, sleeve.matrix);
    return torsoMissing.length ? `Torso mesh needs: ${torsoMissing.join(", ")}` : "";
  }

  private meshSource(g: Garment, torso: HTMLCanvasElement): Point[] {
    const a = g.anchors;
    const anchors = TORSO.map((n) => a[n]!);
    const w = torso.width + 2;
    const h = torso.height + 2;
    const hem = mid(anchors[HL], anchors[HR]);
    return [
      ...anchors,
      mid(anchors[AL], anchors[AR]),
      lerp(anchors[AL], anchors[AR], 0.3),
      lerp(anchors[AR], anchors[AL], 0.3),
      hem,
      lerp(anchors[AL], anchors[HL], 0.4),
      lerp(anchors[AR], anchors[HR], 0.4),
      [-2, -2],
      [anchors[NC][0], -2],
      [w, -2],
      [w, anchors[AL][1]],
      [w, h],
      [hem[0], h],
      [-2, h],
      [-2, anchors[AR][1]],
    ];
  }

  private drawMesh(layer: HTMLCanvasElement, src: Point[], dst: Point[]) {
    const { ctx } = this;
    for (const [i, j, k] of TRIANGLES) {
      const m = affine(src[i], src[j], src[k], dst[i], dst[j], dst[k]);
      if (!m) continue;
      ctx.save();
      this.identity();
      // Grow each clip triangle slightly so neighbouring triangles overlap instead of leaving hairline seams.
      const cx = (dst[i][0] + dst[j][0] + dst[k][0]) / 3;
      const cy = (dst[i][1] + dst[j][1] + dst[k][1]) / 3;
      ctx.beginPath();
      for (const [x, y] of [dst[i], dst[j], dst[k]]) {
        const d = Math.hypot(x - cx, y - cy) || 1;
        ctx.lineTo(x + ((x - cx) / d) * 1.5, y + ((y - cy) / d) * 1.5);
      }
      ctx.clip();
      this.drawLayer(layer, m);
      ctx.restore();
    }
  }

  private drawLayer(layer: HTMLCanvasElement, m: Matrix) {
    const { dpr } = this;
    this.ctx.setTransform(m[0] * dpr, m[1] * dpr, m[2] * dpr, m[3] * dpr, m[4] * dpr, m[5] * dpr);
    this.ctx.drawImage(layer, 0, 0);
  }

  private identity() {
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  private drawBody(sk: Skeleton) {
    const { ctx } = this;
    this.identity();
    ctx.fillStyle = ctx.strokeStyle = BODY_COLOR;
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(...sk.right.shoulder);
    ctx.lineTo(...sk.left.shoulder);
    ctx.lineTo(...sk.legLeft[0]);
    ctx.lineTo(...sk.legRight[0]);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 0.17 * SHOULDER_W;
    ctx.stroke();
    ctx.beginPath();
    for (const limb of [[sk.left.shoulder, sk.left.elbow, sk.left.wrist], [sk.right.shoulder, sk.right.elbow, sk.right.wrist], sk.legLeft, sk.legRight]) {
      ctx.moveTo(...limb[0]);
      for (const p of limb.slice(1)) ctx.lineTo(...p);
    }
    ctx.moveTo(WIDTH / 2, sk.left.shoulder[1]);
    ctx.lineTo(...sk.head);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(sk.head[0], sk.head[1], sk.headR, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawJoints(sk: Skeleton) {
    const { ctx } = this;
    this.identity();
    ctx.globalAlpha = 0.75;
    ctx.strokeStyle = ctx.fillStyle = JOINT_COLOR;
    ctx.lineWidth = 1.5;
    const chains = [
      [sk.left.wrist, sk.left.elbow, sk.left.shoulder, sk.right.shoulder, sk.right.elbow, sk.right.wrist],
      [sk.left.shoulder, sk.legLeft[0], sk.legRight[0], sk.right.shoulder],
      [...sk.legLeft],
      [...sk.legRight],
    ];
    ctx.beginPath();
    for (const chain of chains) {
      ctx.moveTo(...chain[0]);
      for (const p of chain.slice(1)) ctx.lineTo(...p);
    }
    ctx.stroke();
    for (const p of chains.flat()) {
      ctx.beginPath();
      ctx.arc(p[0], p[1], 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}
