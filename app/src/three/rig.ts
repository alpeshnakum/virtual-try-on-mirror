import {
  Bone,
  BufferGeometry,
  DoubleSide,
  Euler,
  Float32BufferAttribute,
  MathUtils,
  Matrix4,
  MeshBasicMaterial,
  Object3D,
  Quaternion,
  Skeleton,
  SkinnedMesh,
  Texture,
  Uint16BufferAttribute,
  Vector3,
  type Material,
  type Mesh,
} from "three";
import { TRY_ON_3D } from "../config";
import type { GarmentModelMeta, ModelAnchor } from "./model-meta";

export const HIPS = 0;
export const CHEST = 1;
const UP = new Vector3(0, 1, 0);
// Vertices closer than this are one point of the surface (UV seams and split primitives duplicate them).
const WELD = 1e-4;
// Sleeve flood: a vertex must be this far past the armhole to carry it on.
const PAST = 0.005;
// Sleeve vertices this close to the armhole form its rim.
const RIM = 0.02;
// Parts with fewer than this share of the vertices (buttons, cords, buckles) take their weights from the nearest
// vertex of a bigger part, so they follow the surface they sit on.
const SMALL_PART = 0.03;
const CELL = 0.02;
// Off-surface parts (cords, straps) outside the armhole and within this distance of a sleeve move with it.
const ACCESSORY = 0.05;
const RING = 16;
const TORSO_RINGS = 10;
const ARM_RINGS = 9;
// The arm stand-ins start this far down the upper arm (0..1), clear of the shoulder, which bends the most.
const ARM_START = 0.35;

const SIDES = [
  { sign: 1, upper: 2, fore: 3, seam: "shoulderLeft", armpit: "armpitLeft", elbow: "elbowLeft", cuff: "cuffLeft" },
  { sign: -1, upper: 4, fore: 5, seam: "shoulderRight", armpit: "armpitRight", elbow: "elbowRight", cuff: "cuffRight" },
] as const;

export type Arm = {
  upper: number;
  fore: number;
  joint: Vector3;
  elbow: Vector3;
  upperDir: Vector3;
  foreDir: Vector3;
  upperLength: number;
  foreLength: number;
  // Rest orientation of each bone: its local +Y runs along the limb, so scaling Y stretches the sleeve.
  upperRest: Quaternion;
  foreRest: Quaternion;
};

export type Rig = {
  root: Object3D;
  bones: Bone[];
  // Wearer's left, then right.
  arms: Arm[];
  // Rest positions of the chest and hips bones: the shoulder joints' and the hip joints' midpoints.
  shoulderMid: Vector3;
  hip: Vector3;
  jointSpan: number;
  dispose(): void;
};

const smoothstep = (a: number, b: number, x: number) => {
  const t = MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

function canonicalMatrix(meta: GarmentModelMeta) {
  const { rotation: r, scale: s, translation: t } = meta.transform;
  const d = MathUtils.DEG2RAD;
  return new Matrix4()
    .makeRotationFromEuler(new Euler(r[0] * d, r[1] * d, r[2] * d, "XYZ"))
    .premultiply(new Matrix4().makeScale(s, s, s))
    .premultiply(new Matrix4().makeTranslation(t[0], t[1], t[2]));
}

function anchor(meta: GarmentModelMeta, name: ModelAnchor) {
  const a = meta.anchors[name];
  if (!a) throw new Error(`${meta.id}: anchor "${name}" is required`);
  return new Vector3(a[0], a[1], a[2]);
}

type Surface = {
  count: number;
  pos: Float32Array;
  // Compressed sparse rows of neighbouring vertices.
  start: Int32Array;
  next: Int32Array;
  part: Int32Array;
  partSize: Int32Array;
};

// All meshes as one welded surface: position-equal vertices merged, triangle edges as neighbours.
function weld(geometries: BufferGeometry[]) {
  const ids = new Map<string, number>();
  const pos: number[] = [];
  const maps: Int32Array[] = [];
  for (const g of geometries) {
    const p = g.attributes.position;
    const map = new Int32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const z = p.getZ(i);
      const key = `${Math.round(x / WELD)},${Math.round(y / WELD)},${Math.round(z / WELD)}`;
      let id = ids.get(key);
      if (id === undefined) {
        id = ids.size;
        ids.set(key, id);
        pos.push(x, y, z);
      }
      map[i] = id;
    }
    maps.push(map);
  }
  const count = ids.size;
  const triangles = (g: BufferGeometry, map: Int32Array, visit: (a: number, b: number, c: number) => void) => {
    const index = g.index;
    const n = index ? index.count : g.attributes.position.count;
    for (let i = 0; i + 2 < n; i += 3) {
      if (index) visit(map[index.getX(i)], map[index.getX(i + 1)], map[index.getX(i + 2)]);
      else visit(map[i], map[i + 1], map[i + 2]);
    }
  };
  const degree = new Int32Array(count + 1);
  geometries.forEach((g, k) =>
    triangles(g, maps[k], (a, b, c) => {
      degree[a] += 2;
      degree[b] += 2;
      degree[c] += 2;
    }),
  );
  const start = new Int32Array(count + 1);
  for (let i = 0; i < count; i++) start[i + 1] = start[i] + degree[i];
  const fill = start.slice(0, count);
  const next = new Int32Array(start[count]);
  const link = (a: number, b: number) => {
    next[fill[a]++] = b;
    next[fill[b]++] = a;
  };
  geometries.forEach((g, k) =>
    triangles(g, maps[k], (a, b, c) => {
      link(a, b);
      link(b, c);
      link(c, a);
    }),
  );

  const part = new Int32Array(count).fill(-1);
  const sizes: number[] = [];
  const stack: number[] = [];
  for (let s = 0; s < count; s++) {
    if (part[s] >= 0) continue;
    const id = sizes.length;
    let size = 0;
    part[s] = id;
    stack.push(s);
    while (stack.length) {
      const v = stack.pop()!;
      size++;
      for (let e = start[v]; e < start[v + 1]; e++) {
        if (part[next[e]] < 0) {
          part[next[e]] = id;
          stack.push(next[e]);
        }
      }
    }
    sizes.push(size);
  }
  const surface: Surface = { count, pos: Float32Array.from(pos), start, next, part, partSize: Int32Array.from(sizes) };
  return { surface, maps };
}

type SleeveArm = Arm & { seam: Vector3; armpit: Vector3; cuff: Vector3; elbowAxis: Vector3; sign: number };

// The garment's arm/torso split, joints and per-vertex bone weights, all in the canonical frame.
class Weights {
  readonly jointSpan: number;
  readonly shoulderMid: Vector3;
  readonly hip: Vector3;
  // Centre of the hips/chest weight blend.
  readonly waist: Vector3;
  readonly arms: SleeveArm[];

  constructor(meta: GarmentModelMeta) {
    const seamL = anchor(meta, "shoulderLeft");
    const seamR = anchor(meta, "shoulderRight");
    const mid = seamL.clone().add(seamR).multiplyScalar(0.5);
    // Sized by the shoulder seams, unless that leaves the hem above the hips: then sized by length instead (within
    // maxUpscale), as for dropped shoulders, whose seams sit out on the upper arm.
    const hemY = meta.anchors.hemLeft && meta.anchors.hemRight ? (meta.anchors.hemLeft[1] + meta.anchors.hemRight[1]) / 2 : 0;
    const byWidth = seamL.distanceTo(seamR) / TRY_ON_3D.seamOverJoint;
    const byLength = (mid.y - hemY) / (TRY_ON_3D.torsoLength + TRY_ON_3D.jointDown);
    this.jointSpan = Math.max(Math.min(byWidth, byLength), byWidth / TRY_ON_3D.maxUpscale);
    this.arms = SIDES.map((side) => {
      const seam = anchor(meta, side.seam);
      const armpit = anchor(meta, side.armpit);
      const elbow = anchor(meta, side.elbow);
      const cuff = anchor(meta, side.cuff);
      const joint = seam.clone().sub(mid).multiplyScalar(this.jointSpan / seamL.distanceTo(seamR)).add(mid);
      joint.y -= TRY_ON_3D.jointDown * this.jointSpan;
      joint.z = (seam.z + armpit.z) / 2;
      const upperDir = elbow.clone().sub(joint).normalize();
      const foreDir = cuff.clone().sub(elbow).normalize();
      return {
        upper: side.upper,
        fore: side.fore,
        sign: side.sign,
        seam,
        armpit,
        joint,
        elbow,
        cuff,
        upperDir,
        foreDir,
        upperLength: joint.distanceTo(elbow),
        foreLength: elbow.distanceTo(cuff),
        upperRest: new Quaternion().setFromUnitVectors(UP, upperDir),
        foreRest: new Quaternion().setFromUnitVectors(UP, foreDir),
        elbowAxis: upperDir.clone().add(foreDir).normalize(),
      };
    });
    this.shoulderMid = this.arms[0].joint.clone().add(this.arms[1].joint).multiplyScalar(0.5);
    this.hip = this.shoulderMid.clone();
    this.hip.y -= TRY_ON_3D.torsoLength * this.jointSpan;
    this.waist = this.hip.clone().lerp(this.shoulderMid, TRY_ON_3D.waist);
  }

  // Horizontal distance outward past the armhole: the line from the armpit up to the seam's outer end, straight
  // down below the armpit and straight up above the seam. Negative on the torso side.
  pastArmhole(side: number, x: number, y: number) {
    const arm = this.arms[side];
    const out = arm.sign * x;
    const a = arm.sign * arm.armpit.x;
    const s = arm.sign * arm.seam.x;
    if (y <= arm.armpit.y) return out - a;
    if (y >= arm.seam.y) return out - s;
    return out - (a + ((s - a) * (y - arm.armpit.y)) / (arm.seam.y - arm.armpit.y));
  }

  // Sleeve side per vertex (0 left, 1 right, -1 torso), flooded over the surface from the vertices nearest the
  // elbow and cuff anchors without crossing the armhole. A sleeve hanging close to the torso can come within a few
  // centimetres of it, so closeness alone can't tell them apart; connectivity can.
  sleeves(s: Surface) {
    const side = new Int8Array(s.count).fill(-1);
    const p = s.pos;
    const dist2 = (v: number, q: Vector3) => (p[3 * v] - q.x) ** 2 + (p[3 * v + 1] - q.y) ** 2 + (p[3 * v + 2] - q.z) ** 2;
    this.arms.forEach((arm, k) => {
      const queue: number[] = [];
      for (const target of [arm.elbow, arm.cuff]) {
        let nearest = Infinity;
        for (let v = 0; v < s.count; v++) nearest = Math.min(nearest, dist2(v, target));
        const reach = (Math.sqrt(nearest) * 1.2 + 0.005) ** 2;
        for (let v = 0; v < s.count; v++) {
          if (side[v] < 0 && dist2(v, target) <= reach && this.pastArmhole(k, p[3 * v], p[3 * v + 1]) > PAST) {
            side[v] = k;
            queue.push(v);
          }
        }
      }
      while (queue.length) {
        const v = queue.pop()!;
        for (let e = s.start[v]; e < s.start[v + 1]; e++) {
          const u = s.next[e];
          if (side[u] < 0 && this.pastArmhole(k, p[3 * u], p[3 * u + 1]) > PAST) {
            side[u] = k;
            queue.push(u);
          }
        }
      }
    });
    return side;
  }

  // Nearest point on the arm's joint→elbow→cuff line: t 0..1 along the upper arm, 1..2 along the forearm.
  onArm(arm: SleeveArm, v: Vector3, at: Vector3) {
    const upper = MathUtils.clamp(at.subVectors(v, arm.joint).dot(arm.upperDir) / arm.upperLength, 0, 1);
    const fore = MathUtils.clamp(at.subVectors(v, arm.elbow).dot(arm.foreDir) / arm.foreLength, 0, 1);
    const du = v.distanceTo(at.lerpVectors(arm.joint, arm.elbow, upper));
    const df = v.distanceTo(at.lerpVectors(arm.elbow, arm.cuff, fore));
    return du < df ? { t: upper, distance: du } : { t: 1 + fore, distance: df };
  }

  // Sleeve radius at ARM_RINGS points along t 0..2: the innermost sleeve surface around each.
  radii(s: Surface, side: Int8Array) {
    const p = s.pos;
    const v3 = new Vector3();
    const at = new Vector3();
    return this.arms.map((arm, k) => {
      const radius = new Array<number>(ARM_RINGS).fill(Infinity);
      for (let v = 0; v < s.count; v++) {
        if (side[v] !== k) continue;
        const { t, distance } = this.onArm(arm, v3.set(p[3 * v], p[3 * v + 1], p[3 * v + 2]), at);
        const ring = Math.round((t / 2) * (ARM_RINGS - 1));
        radius[ring] = Math.min(radius[ring], distance);
      }
      for (let r = 1; r < ARM_RINGS; r++) if (!isFinite(radius[r])) radius[r] = radius[r - 1];
      for (let r = ARM_RINGS - 2; r >= 0; r--) if (!isFinite(radius[r])) radius[r] = radius[r + 1];
      return radius;
    });
  }

  // Bone indices and weights (4 each) per welded vertex.
  compute(s: Surface) {
    const p = s.pos;
    const side = this.sleeves(s);
    const radii = this.radii(s, side);
    const B = TRY_ON_3D.armholeBlend;
    const main = s.partSize.indexOf(Math.max(...s.partSize));
    const v3 = new Vector3();
    const at = new Vector3();
    for (let v = 0; v < s.count; v++) {
      if (side[v] >= 0 || s.part[v] === main) continue;
      for (let k = 0; k < 2; k++) {
        if (this.pastArmhole(k, p[3 * v], p[3 * v + 1]) <= PAST || !isFinite(radii[k][0])) continue;
        const { t, distance } = this.onArm(this.arms[k], v3.set(p[3 * v], p[3 * v + 1], p[3 * v + 2]), at);
        if (distance < radii[k][Math.round((t / 2) * (ARM_RINGS - 1))] + ACCESSORY) side[v] = k;
      }
    }
    // Sleeve rims, sorted by height for a windowed nearest search.
    const rims = this.arms.map((_, k) => {
      const rim: number[] = [];
      for (let v = 0; v < s.count; v++) if (side[v] === k && this.pastArmhole(k, p[3 * v], p[3 * v + 1]) < RIM) rim.push(v);
      return rim.sort((a, b) => p[3 * a + 1] - p[3 * b + 1]);
    });
    const rimDistance = (k: number, v: number) => {
      const rim = rims[k];
      const y = p[3 * v + 1];
      let lo = 0;
      let hi = rim.length;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (p[3 * rim[m] + 1] < y - B) lo = m + 1;
        else hi = m;
      }
      let best = B * B;
      for (let i = lo; i < rim.length && p[3 * rim[i] + 1] <= y + B; i++) {
        const r = rim[i];
        best = Math.min(best, (p[3 * r] - p[3 * v]) ** 2 + (p[3 * r + 1] - y) ** 2 + (p[3 * r + 2] - p[3 * v + 2]) ** 2);
      }
      return Math.sqrt(best);
    };

    const index = new Uint16Array(s.count * 4);
    const weight = new Float32Array(s.count * 4);
    for (let v = 0; v < s.count; v++) {
      const x = p[3 * v];
      const y = p[3 * v + 1];
      let k = side[v];
      let arm = 0;
      if (k >= 0) arm = smoothstep(-B, B, this.pastArmhole(k, x, y));
      else {
        k = x >= this.shoulderMid.x ? 0 : 1;
        if (this.pastArmhole(k, x, y) > -B) arm = smoothstep(-B, B, -rimDistance(k, v));
      }
      v3.set(x, y, p[3 * v + 2]);
      this.write(v, k, arm, v3, index, weight);
    }

    // Small parts: weights of the nearest vertex on a bigger part, found through a grid of CELL-sized boxes.
    const small = (v: number) => s.partSize[s.part[v]] < SMALL_PART * s.count;
    const cell = (x: number) => Math.floor(x / CELL) + 512;
    const key = (x: number, y: number, z: number) => (x * 1024 + y) * 1024 + z;
    const grid = new Map<number, number[]>();
    for (let v = 0; v < s.count; v++) {
      if (small(v)) continue;
      const k = key(cell(p[3 * v]), cell(p[3 * v + 1]), cell(p[3 * v + 2]));
      const list = grid.get(k);
      if (list) list.push(v);
      else grid.set(k, [v]);
    }
    for (let v = 0; v < s.count; v++) {
      if (!small(v)) continue;
      const cx = cell(p[3 * v]);
      const cy = cell(p[3 * v + 1]);
      const cz = cell(p[3 * v + 2]);
      let from = -1;
      for (let r = 1; r <= 16 && from < 0; r *= 2) {
        let best = Infinity;
        for (let i = -r; i <= r; i++) {
          for (let j = -r; j <= r; j++) {
            for (let l = -r; l <= r; l++) {
              for (const u of grid.get(key(cx + i, cy + j, cz + l)) ?? []) {
                const d = (p[3 * u] - p[3 * v]) ** 2 + (p[3 * u + 1] - p[3 * v + 1]) ** 2 + (p[3 * u + 2] - p[3 * v + 2]) ** 2;
                if (d < best) {
                  best = d;
                  from = u;
                }
              }
            }
          }
        }
      }
      if (from < 0) continue;
      index.copyWithin(4 * v, 4 * from, 4 * from + 4);
      weight.copyWithin(4 * v, 4 * from, 4 * from + 4);
      side[v] = side[from];
    }
    return { index, weight, side, radii };
  }

  // Torso: hips below the waist, chest above, blended. Sleeve share `arm` split between upper arm and forearm
  // across the elbow.
  write(v: number, side: number, arm: number, p: Vector3, index: Uint16Array, weight: Float32Array) {
    const a = this.arms[side];
    const W = TRY_ON_3D.waistBlend;
    const E = TRY_ON_3D.elbowBlend;
    const chest = smoothstep(this.waist.y - W, this.waist.y + W, p.y);
    const fore = smoothstep(-E, E, (p.x - a.elbow.x) * a.elbowAxis.x + (p.y - a.elbow.y) * a.elbowAxis.y + (p.z - a.elbow.z) * a.elbowAxis.z);
    index[4 * v] = HIPS;
    index[4 * v + 1] = CHEST;
    index[4 * v + 2] = a.upper;
    index[4 * v + 3] = a.fore;
    weight[4 * v] = (1 - arm) * (1 - chest);
    weight[4 * v + 1] = (1 - arm) * chest;
    weight[4 * v + 2] = arm * (1 - fore);
    weight[4 * v + 3] = arm * fore;
  }

  // Depth-only body inside the garment: a column through the torso's cross-sections and a tube along each sleeve,
  // shrunk by `inset` so it never pokes through. Hides the garment's inside where the real body would.
  body(s: Surface, side: Int8Array, radii: number[][]) {
    const p = s.pos;
    const inset = TRY_ON_3D.inset;
    const positions: number[] = [];
    const faces: number[] = [];
    const index: number[] = [];
    const weight: number[] = [];
    const idx = new Uint16Array(4);
    const wt = new Float32Array(4);
    const v3 = new Vector3();
    const vertex = (x: number, y: number, z: number, k: number, arm: number) => {
      v3.set(x, y, z);
      this.write(0, k, arm, v3, idx, wt);
      positions.push(x, y, z);
      index.push(...idx);
      weight.push(...wt);
      return positions.length / 3 - 1;
    };
    const tube = (rings: number[][], k: number, arm: number) => {
      for (let r = 0; r + 1 < rings.length; r++) {
        for (let i = 0; i < RING; i++) {
          const a = rings[r][i];
          const b = rings[r][(i + 1) % RING];
          const c = rings[r + 1][i];
          const d = rings[r + 1][(i + 1) % RING];
          faces.push(a, b, d, a, d, c);
        }
      }
      const last = rings[rings.length - 1];
      let x = 0;
      let y = 0;
      let z = 0;
      for (const v of last) {
        x += positions[3 * v] / RING;
        y += positions[3 * v + 1] / RING;
        z += positions[3 * v + 2] / RING;
      }
      const centre = vertex(x, y, z, k, arm);
      for (let i = 0; i < RING; i++) faces.push(last[i], last[(i + 1) % RING], centre);
    };

    // Each torso cross-section follows the garment's innermost layer: per direction from the section's centre, the
    // nearest torso vertex (linings and inner layers included), so the column stays inside all of them.
    let low = Infinity;
    for (let v = 0; v < s.count; v++) if (side[v] < 0) low = Math.min(low, p[3 * v + 1]);
    // Below the shoulders, where a raised arm pulls the garment in.
    const armpit = (this.arms[0].armpit.y + this.arms[1].armpit.y) / 2;
    const top = armpit + 0.4 * (this.shoulderMid.y - armpit);
    const step = (top - low) / (TORSO_RINGS - 1);
    const torsoRings: number[][] = [];
    for (let r = 0; r < TORSO_RINGS; r++) {
      const y = low + r * step;
      const members: number[] = [];
      const box = [Infinity, -Infinity, Infinity, -Infinity];
      for (let v = 0; v < s.count; v++) {
        if (side[v] >= 0 || Math.abs(p[3 * v + 1] - y) > step / 2) continue;
        if (this.pastArmhole(0, p[3 * v], p[3 * v + 1]) > 0 || this.pastArmhole(1, p[3 * v], p[3 * v + 1]) > 0) continue;
        members.push(v);
        box[0] = Math.min(box[0], p[3 * v]);
        box[1] = Math.max(box[1], p[3 * v]);
        box[2] = Math.min(box[2], p[3 * v + 2]);
        box[3] = Math.max(box[3], p[3 * v + 2]);
      }
      if (!members.length) break;
      const cx = (box[0] + box[1]) / 2;
      const cz = (box[2] + box[3]) / 2;
      const hx = Math.max((box[1] - box[0]) / 2, 1e-3);
      const hz = Math.max((box[3] - box[2]) / 2, 1e-3);
      const near = new Array<number>(RING).fill(Infinity);
      for (const v of members) {
        const x = (p[3 * v] - cx) / hx;
        const z = (p[3 * v + 2] - cz) / hz;
        const sector = Math.round(((Math.atan2(z, x) / (2 * Math.PI)) * RING + RING) % RING) % RING;
        near[sector] = Math.min(near[sector], Math.hypot(x, z));
      }
      // Open directions (a jacket's front opening) take the nearer of their closed neighbours.
      for (let pass = 0; pass < RING && near.some((d) => !isFinite(d)); pass++) {
        const before = near.slice();
        for (let i = 0; i < RING; i++) {
          if (isFinite(before[i])) continue;
          near[i] = Math.min(before[(i + 1) % RING], before[(i + RING - 1) % RING]);
        }
      }
      torsoRings.push(
        near.map((d, i) => {
          const t = (i / RING) * Math.PI * 2;
          const x = cx + Math.cos(t) * d * inset * hx;
          return vertex(x, y, cz + Math.sin(t) * d * inset * hz, x >= this.shoulderMid.x ? 0 : 1, 0);
        }),
      );
    }
    if (torsoRings.length > 1) tube(torsoRings, 0, 0);

    this.arms.forEach((arm, k) => {
      const radius = radii[k];
      if (!radius.every(isFinite)) return;
      const rings = radius.map((_, r) => {
        const t = ARM_START + (r / (ARM_RINGS - 1)) * (2 - ARM_START);
        const rr = radius[Math.round((t / 2) * (ARM_RINGS - 1))];
        const c = t <= 1 ? new Vector3().lerpVectors(arm.joint, arm.elbow, t) : new Vector3().lerpVectors(arm.elbow, arm.cuff, t - 1);
        const axis = t < 1 ? arm.upperDir : t > 1 ? arm.foreDir : arm.elbowAxis;
        const u = new Vector3().crossVectors(axis, Math.abs(axis.z) < 0.9 ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0)).normalize();
        const w = new Vector3().crossVectors(axis, u);
        return Array.from({ length: RING }, (_, i) => {
          const a = (i / RING) * Math.PI * 2;
          const o = c.clone().addScaledVector(u, Math.cos(a) * rr * inset).addScaledVector(w, Math.sin(a) * rr * inset);
          return vertex(o.x, o.y, o.z, k, 1);
        });
      });
      tube(rings, k, 1);
    });

    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("skinIndex", new Uint16BufferAttribute(index, 4));
    geometry.setAttribute("skinWeight", new Float32BufferAttribute(weight, 4));
    geometry.setIndex(faces);
    return geometry;
  }
}

// Turns a static garment into skinned meshes on a six-bone skeleton (hips, chest, upper arms, forearms) placed
// from its anchors. Bones hang flat under one root so each can be posed and stretched on its own.
export function buildRig(scene: Object3D, meta: GarmentModelMeta, occluder: Material): Rig {
  const canonical = canonicalMatrix(meta);
  scene.updateMatrixWorld(true);
  const parts: { geometry: BufferGeometry; material: Material | Material[] }[] = [];
  scene.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry.clone();
    for (const name of Object.keys(geometry.attributes)) if (name.startsWith("skin")) geometry.deleteAttribute(name);
    geometry.morphAttributes = {};
    geometry.applyMatrix4(new Matrix4().multiplyMatrices(canonical, mesh.matrixWorld));
    parts.push({ geometry, material: mesh.material });
  });
  if (!parts.length) throw new Error(`${meta.id}: the model has no meshes`);

  const rig = new Weights(meta);
  const { surface, maps } = weld(parts.map((part) => part.geometry));
  const { index, weight, side, radii } = rig.compute(surface);
  rig.arms.forEach((_, k) => {
    const n = side.reduce((sum, s) => sum + (s === k ? 1 : 0), 0);
    if (n < 50) console.warn(`${meta.id}: only ${n} sleeve vertices found; check the elbow, cuff and armpit anchors`);
  });

  const root = new Object3D();
  const bones = Array.from({ length: 6 }, () => new Bone());
  bones[HIPS].position.copy(rig.hip);
  bones[CHEST].position.copy(rig.shoulderMid);
  for (const arm of rig.arms) {
    bones[arm.upper].position.copy(arm.joint);
    bones[arm.upper].quaternion.copy(arm.upperRest);
    bones[arm.fore].position.copy(arm.elbow);
    bones[arm.fore].quaternion.copy(arm.foreRest);
  }
  root.add(...bones);
  root.updateMatrixWorld(true);
  const skeleton = new Skeleton(bones);

  const skin = (geometry: BufferGeometry, material: Material | Material[], order: number) => {
    const mesh = new SkinnedMesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    mesh.bind(skeleton);
    root.add(mesh);
  };
  parts.forEach(({ geometry, material }, k) => {
    const map = maps[k];
    const n = map.length;
    const idx = new Uint16Array(n * 4);
    const w = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      idx.set(index.subarray(4 * map[i], 4 * map[i] + 4), 4 * i);
      w.set(weight.subarray(4 * map[i], 4 * map[i] + 4), 4 * i);
    }
    geometry.setAttribute("skinIndex", new Uint16BufferAttribute(idx, 4));
    geometry.setAttribute("skinWeight", new Float32BufferAttribute(w, 4));
    skin(geometry, material, 1);
  });
  const body = rig.body(surface, side, radii);
  skin(body, occluder, 0);

  return {
    root,
    bones,
    arms: rig.arms,
    shoulderMid: rig.shoulderMid,
    hip: rig.hip,
    jointSpan: rig.jointSpan,
    dispose() {
      skeleton.dispose();
      body.dispose();
      for (const { geometry, material } of parts) {
        geometry.dispose();
        for (const m of Array.isArray(material) ? material : [material]) {
          for (const value of Object.values(m)) if (value instanceof Texture) value.dispose();
          m.dispose();
        }
      }
    },
  };
}

export function occluderMaterial() {
  return new MeshBasicMaterial({ colorWrite: false, side: DoubleSide });
}
