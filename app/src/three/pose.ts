import { MathUtils, Matrix4, Quaternion, Vector3, type Object3D } from "three";
import { L_HIP, L_SHOULDER, R_HIP, R_SHOULDER } from "../body-state";
import { TRY_ON_3D } from "../config";
import { CHEST, HIPS, type Rig } from "./rig";

const NOSE = 0;
const L_EYE = 2;
const R_EYE = 5;
const L_EAR = 7;
const R_EAR = 8;
const L_MOUTH = 9;
const R_MOUTH = 10;
const LIFTED = 25;
// Wearer's left, then right, like Rig.arms.
const ARMS = [
  { shoulder: 11, elbow: 13, wrist: 15 },
  { shoulder: 12, elbow: 14, wrist: 16 },
];
const UP = new Vector3(0, 1, 0);

// Poses the rig on the smoothed landmarks, in canvas space: x right, y up (−pixel y), z towards the camera, all in
// canvas pixels, so an orthographic camera over the canvas puts every joint exactly on its 2D landmark. Depth comes
// from MediaPipe's world landmarks, scaled to pixels by comparing their shoulder and torso lengths with the image's.
// Allocation-free.
export class Poser {
  // Landmarks 0–24 lifted to 3D.
  readonly points = Array.from({ length: LIFTED }, () => new Vector3());
  // Shoulder-joint span in canvas pixels (3D).
  span = 0;
  readonly chest = new Quaternion();
  private readonly hips = new Quaternion();
  private readonly across = new Vector3();
  private readonly hipAcross = new Vector3();
  private readonly up = new Vector3();
  private readonly spine = new Vector3();
  private readonly y = new Vector3();
  private readonly z = new Vector3();
  private readonly shoulders = new Vector3();
  private readonly joint = new Vector3();
  private readonly elbow = new Vector3();
  private readonly v = new Vector3();
  private readonly mouth = new Vector3();
  private readonly down = new Vector3();
  private readonly m = new Matrix4();
  private readonly swing = new Quaternion();
  private readonly upperQ = new Quaternion();
  private readonly foreQ = new Quaternion();
  // Last seen limb directions and lengths per arm: [upper, fore].
  private readonly dirs = [
    [new Vector3(), new Vector3()],
    [new Vector3(), new Vector3()],
  ];
  private readonly lengths = [
    [0, 0],
    [0, 0],
  ];

  reset() {
    for (const l of this.lengths) l[0] = l[1] = 0;
  }

  update(rig: Rig, image: Float32Array, world: Float32Array, visibility: Float32Array) {
    const P = this.points;
    for (let i = 0; i < LIFTED; i++) P[i].set(image[2 * i], -image[2 * i + 1], 0);
    const span2 = Math.hypot(image[2 * L_SHOULDER] - image[2 * R_SHOULDER], image[2 * L_SHOULDER + 1] - image[2 * R_SHOULDER + 1]);
    const torso2 = Math.hypot(
      (image[2 * L_SHOULDER] + image[2 * R_SHOULDER] - image[2 * L_HIP] - image[2 * R_HIP]) / 2,
      (image[2 * L_SHOULDER + 1] + image[2 * R_SHOULDER + 1] - image[2 * L_HIP + 1] - image[2 * R_HIP + 1]) / 2,
    );
    const spanW = Math.hypot(world[3 * L_SHOULDER] - world[3 * R_SHOULDER], world[3 * L_SHOULDER + 1] - world[3 * R_SHOULDER + 1]);
    const torsoW = Math.hypot(
      (world[3 * L_SHOULDER] + world[3 * R_SHOULDER] - world[3 * L_HIP] - world[3 * R_HIP]) / 2,
      (world[3 * L_SHOULDER + 1] + world[3 * R_SHOULDER + 1] - world[3 * L_HIP + 1] - world[3 * R_HIP + 1]) / 2,
    );
    if (span2 + torso2 < 1 || spanW + torsoW <= 0) return false;
    const k = (span2 + torso2) / (spanW + torsoW);
    const zRef = (world[3 * L_SHOULDER + 2] + world[3 * R_SHOULDER + 2]) / 2;
    for (let i = 0; i < LIFTED; i++) P[i].z = -(world[3 * i + 2] - zRef) * k;

    const across = this.across.subVectors(P[L_SHOULDER], P[R_SHOULDER]);
    this.span = across.length();
    if (this.span < 1) return false;
    across.divideScalar(this.span);
    const shoulders = this.shoulders.addVectors(P[L_SHOULDER], P[R_SHOULDER]).multiplyScalar(0.5);
    const spine = this.spine.addVectors(P[L_HIP], P[R_HIP]).multiplyScalar(0.5).sub(shoulders);
    spine.z *= TRY_ON_3D.pitchGain;
    const torso = spine.length();
    if (torso < 1) return false;
    const up = this.up.copy(spine).divideScalar(-torso);
    // Chest: the shoulder line exactly (roll and turn), the spine for the rest.
    this.frame(across, up, this.chest);
    // Hips: mostly the hip line, with some of the shoulder line so a noisy hip line twists the hem less.
    const hipAcross = this.hipAcross.subVectors(P[L_HIP], P[R_HIP]).normalize().multiplyScalar(2).add(across).normalize();
    this.frame(hipAcross, up, this.hips);

    // The garment's shoulder joints land on the body's and its hip point on the body's hips, the torso stretched
    // lengthwise (within limits) to the body's proportions.
    const scale = this.span / rig.jointSpan;
    const rest = (rig.shoulderMid.y - rig.hip.y) * scale;
    const stretch = MathUtils.clamp(torso / rest, TRY_ON_3D.minTorsoStretch, TRY_ON_3D.maxTorsoStretch);
    const bones = rig.bones;
    bones[CHEST].position.copy(shoulders);
    bones[CHEST].quaternion.copy(this.chest);
    bones[CHEST].scale.set(scale, scale * stretch, scale);
    bones[HIPS].position.copy(shoulders).addScaledVector(spine, (stretch * rest) / torso);
    bones[HIPS].quaternion.copy(this.hips);
    bones[HIPS].scale.set(scale, scale * stretch, scale);

    for (let a = 0; a < 2; a++) {
      const arm = rig.arms[a];
      const ids = ARMS[a];
      const [upperDir, foreDir] = this.dirs[a];
      const lengths = this.lengths[a];
      const joint = this.joint.subVectors(arm.joint, rig.shoulderMid);
      joint.y *= stretch;
      joint.multiplyScalar(scale).applyQuaternion(this.chest).add(shoulders);
      this.limb(P, visibility, ids.shoulder, ids.elbow, upperDir, lengths, 0);
      if (!lengths[0]) upperDir.copy(arm.upperDir).applyQuaternion(this.chest);
      const upperQ = this.aim(arm.upperDir, this.chest, upperDir, this.upperQ);
      const upperStretch = this.stretch(lengths[0], scale * arm.upperLength);
      bones[arm.upper].position.copy(joint);
      bones[arm.upper].quaternion.multiplyQuaternions(upperQ, arm.upperRest);
      bones[arm.upper].scale.set(scale, scale * upperStretch, scale);

      const elbow = this.elbow.copy(joint).addScaledVector(upperDir, scale * upperStretch * arm.upperLength);
      this.limb(P, visibility, ids.elbow, ids.wrist, foreDir, lengths, 1);
      if (!lengths[1]) foreDir.copy(arm.foreDir).applyQuaternion(upperQ);
      const foreQ = this.aim(arm.foreDir, upperQ, foreDir, this.foreQ);
      bones[arm.fore].position.copy(elbow);
      bones[arm.fore].quaternion.multiplyQuaternions(foreQ, arm.foreRest);
      bones[arm.fore].scale.set(scale, scale * this.stretch(lengths[1], scale * arm.foreLength), scale);
    }
    return true;
  }

  // Depth-only head (ellipsoid between the ears and the nose), jaw (sphere under the mouth, so a bowed chin covers
  // the collar) and neck (cylinder from the shoulders to the head).
  placeHead(head: Object3D, jaw: Object3D, neck: Object3D) {
    const P = this.points;
    const width = TRY_ON_3D.headWidth * this.span;
    this.y.set(0, 1, 0).applyQuaternion(this.chest);
    const centre = this.v.addVectors(P[L_EAR], P[R_EAR]).multiplyScalar(0.5);
    centre.lerp(P[NOSE], 0.25).addScaledVector(this.y, 0.05 * width);
    head.position.copy(centre);
    head.quaternion.copy(this.chest);
    head.scale.set(0.5 * width, 0.75 * width, 0.6 * width);
    const mouth = this.mouth.addVectors(P[L_MOUTH], P[R_MOUTH]).multiplyScalar(0.5);
    const down = this.down.addVectors(P[L_EYE], P[R_EYE]).multiplyScalar(-0.5).add(mouth);
    const r = 0.45 * width;
    jaw.position.copy(mouth).addScaledVector(down, 0.4);
    jaw.position.z -= 0.5 * r;
    jaw.scale.setScalar(r);

    const dir = this.z.subVectors(centre, this.shoulders);
    const length = dir.length();
    if (length < 1) return;
    neck.position.addVectors(centre, this.shoulders).multiplyScalar(0.5);
    neck.quaternion.setFromUnitVectors(UP, dir.divideScalar(length));
    neck.scale.set(TRY_ON_3D.neckRadius * this.span, length, TRY_ON_3D.neckRadius * this.span);
  }

  private frame(across: Vector3, up: Vector3, out: Quaternion) {
    const y = this.y.copy(up).addScaledVector(across, -up.dot(across)).normalize();
    const z = this.z.crossVectors(across, y);
    out.setFromRotationMatrix(this.m.makeBasis(across, y, z));
  }

  private limb(P: Vector3[], visibility: Float32Array, from: number, to: number, dir: Vector3, lengths: number[], i: number) {
    if (visibility[from] < TRY_ON_3D.minVisibility || visibility[to] < TRY_ON_3D.minVisibility) return;
    const d = this.v.subVectors(P[to], P[from]);
    const length = d.length();
    if (length < 1) return;
    dir.copy(d).divideScalar(length);
    lengths[i] = length;
  }

  // The parent's turn, then the shortest swing that points the bone's rest direction at `target`.
  private aim(rest: Vector3, parent: Quaternion, target: Vector3, out: Quaternion) {
    const current = this.v.copy(rest).applyQuaternion(parent);
    return out.multiplyQuaternions(this.swing.setFromUnitVectors(current, target), parent);
  }

  private stretch(body: number, garment: number) {
    return body ? MathUtils.clamp(body / garment, TRY_ON_3D.minStretch, TRY_ON_3D.maxStretch) : 1;
  }
}
