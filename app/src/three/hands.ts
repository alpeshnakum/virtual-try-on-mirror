import { LinearFilter, Mesh, PlaneGeometry, ShaderMaterial, Texture, Vector2, type Object3D } from "three";
import { TRY_ON_3D } from "../config";
import type { Poser } from "./pose";

// Wearer's left, then right.
const HANDS = [
  { elbow: 13, wrist: 15, pinky: 17, index: 19, thumb: 21 },
  { elbow: 14, wrist: 16, pinky: 18, index: 20, thumb: 22 },
];
// Hand length (wrist to fingertips) in shoulder spans, and at most this share of the forearm's length in the image,
// which shrinks the same way when the arm points at the camera.
const HAND_LENGTH = 0.5;
const HAND_PER_FOREARM = 0.75;
// Capsule radius in hand lengths.
const HAND_RADIUS = 0.32;
const NOSE = 0;
const EYE_L = 2;
const EYE_R = 5;
const MOUTH_L = 9;
const MOUTH_R = 10;

const VERTEX = `
varying vec2 vPx;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vPx = vec2(world.x, -world.y);
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

// The camera image inside soft capsules along the hand and the thumb, kept only where its colour is close to
// the face's skin (chroma, so shading matters less): a capsule a bit off the hand must not paint the background or
// the person's own clothes over the garment.
const FRAGMENT = `
uniform sampler2D view;
uniform vec2 size;
uniform vec2 hand[3];
uniform vec2 face[4];
uniform float radius;
uniform float alpha;
varying vec2 vPx;

float segment(vec2 p, vec2 a, vec2 b) {
  vec2 ab = b - a;
  float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-3), 0.0, 1.0);
  return length(p - a - ab * t);
}
vec3 camera(vec2 px) { return texture2D(view, vec2(px.x / size.x, 1.0 - px.y / size.y)).rgb; }
vec2 chroma(vec3 c) { return vec2(dot(c, vec3(-0.169, -0.331, 0.5)), dot(c, vec3(0.5, -0.419, -0.081))); }

void main() {
  float d = min(segment(vPx, hand[0], hand[1]), segment(vPx, hand[0], hand[2]));
  float shape = 1.0 - smoothstep(radius * 0.55, radius, d);
  vec3 c = camera(vPx);
  vec3 skin = (camera(face[0]) + camera(face[1]) + camera(face[2]) + camera(face[3])) * 0.25;
  float key = 1.0 - smoothstep(0.035, 0.08, distance(chroma(c), chroma(skin)));
  gl_FragColor = vec4(c, shape * key * alpha);
}`;

// Hands in front of the garment: redraws them from the camera image on top of the 3D render, so a hand crossing the
// body or resting on the other arm is not hidden by the jacket.
export class Hands {
  private readonly texture: Texture;
  private readonly meshes: Mesh[];
  private readonly materials: ShaderMaterial[];
  private readonly face = [new Vector2(), new Vector2(), new Vector2(), new Vector2()];
  private readonly size = new Vector2();

  // `view`: the canvas the camera image is drawn on. Copying it is a GPU copy; uploading the video element itself took
  // ~15 ms a frame here, since camera frames arrive in CPU memory.
  constructor(view: HTMLCanvasElement, parent: Object3D) {
    this.texture = new Texture(view);
    this.texture.minFilter = LinearFilter;
    this.texture.generateMipmaps = false;
    const geometry = new PlaneGeometry(1, 1);
    this.materials = HANDS.map(
      () =>
        new ShaderMaterial({
          vertexShader: VERTEX,
          fragmentShader: FRAGMENT,
          uniforms: {
            view: { value: this.texture },
            size: { value: this.size },
            hand: { value: Array.from({ length: 3 }, () => new Vector2()) },
            face: { value: this.face },
            radius: { value: 1 },
            alpha: { value: 0 },
          },
          transparent: true,
          depthTest: false,
          depthWrite: false,
          toneMapped: false,
        }),
    );
    this.meshes = this.materials.map((material) => {
      const mesh = new Mesh(geometry, material);
      mesh.renderOrder = 2;
      mesh.frustumCulled = false;
      mesh.visible = false;
      parent.add(mesh);
      return mesh;
    });
  }

  hide() {
    for (const mesh of this.meshes) mesh.visible = false;
  }

  // `image`: smoothed landmarks in canvas pixels.
  update(poser: Poser, image: Float32Array, visibility: Float32Array, width: number, height: number) {
    this.size.set(width, height);
    const px = (i: number, out: Vector2) => out.set(image[2 * i], image[2 * i + 1]);
    const [nose, cheekL, cheekR, brow] = this.face;
    px(NOSE, nose);
    cheekL.set((image[2 * EYE_L] + image[2 * MOUTH_L]) / 2, (image[2 * EYE_L + 1] + image[2 * MOUTH_L + 1]) / 2);
    cheekR.set((image[2 * EYE_R] + image[2 * MOUTH_R]) / 2, (image[2 * EYE_R + 1] + image[2 * MOUTH_R + 1]) / 2);
    brow.set(
      (3 * (image[2 * EYE_L] + image[2 * EYE_R]) - image[2 * MOUTH_L] - image[2 * MOUTH_R]) / 4,
      (3 * (image[2 * EYE_L + 1] + image[2 * EYE_R + 1]) - image[2 * MOUTH_L + 1] - image[2 * MOUTH_R + 1]) / 4,
    );

    let any = false;
    for (let h = 0; h < 2; h++) {
      const ids = HANDS[h];
      const mesh = this.meshes[h];
      const uniforms = this.materials[h].uniforms;
      // Behind the shoulders' depth by more than handBehind spans: the hand is behind the body.
      const behind = -poser.points[ids.wrist].z / (TRY_ON_3D.handBehind * poser.span);
      const a = 1 - Math.min(1, Math.max(0, 2 * behind - 1));
      mesh.visible = a > 0 && visibility[ids.wrist] >= TRY_ON_3D.minVisibility;
      if (!mesh.visible) continue;
      any = true;
      const wx = image[2 * ids.wrist];
      const wy = image[2 * ids.wrist + 1];
      let fx = wx - image[2 * ids.elbow];
      let fy = wy - image[2 * ids.elbow + 1];
      const forearm = Math.hypot(fx, fy);
      if (forearm < 1) {
        mesh.visible = false;
        continue;
      }
      fx /= forearm;
      fy /= forearm;
      // The hand points away from the elbow; the knuckles may bend it at the wrist but, blurred or misplaced, must
      // not turn it back over the forearm (bare skin there would paint the arm over the sleeve).
      let dx = (image[2 * ids.pinky] + image[2 * ids.index]) / 2 - wx;
      let dy = (image[2 * ids.pinky + 1] + image[2 * ids.index + 1]) / 2 - wy;
      const knuckles = Math.hypot(dx, dy);
      if (knuckles > 1 && (dx * fx + dy * fy) / knuckles > 0) {
        dx = dx / knuckles + fx;
        dy = dy / knuckles + fy;
      } else {
        dx = fx;
        dy = fy;
      }
      const dl = Math.hypot(dx, dy);
      const length = Math.min(HAND_LENGTH * poser.span, HAND_PER_FOREARM * forearm);
      dx *= length / dl;
      dy *= length / dl;
      const [base, tip, thumb] = uniforms.hand.value as Vector2[];
      // From a little past the wrist (the cuff ends there).
      base.set(wx + 0.25 * dx, wy + 0.25 * dy);
      tip.set(wx + dx, wy + dy);
      px(ids.thumb, thumb);
      if ((thumb.x - wx) * fx + (thumb.y - wy) * fy <= 0 || Math.hypot(thumb.x - wx, thumb.y - wy) > length) thumb.copy(base);
      const radius = HAND_RADIUS * length;
      uniforms.radius.value = radius;
      uniforms.alpha.value = a;
      const minX = Math.min(base.x, tip.x, thumb.x) - radius;
      const maxX = Math.max(base.x, tip.x, thumb.x) + radius;
      const minY = Math.min(base.y, tip.y, thumb.y) - radius;
      const maxY = Math.max(base.y, tip.y, thumb.y) + radius;
      mesh.position.set((minX + maxX) / 2, -(minY + maxY) / 2, 0);
      mesh.scale.set(maxX - minX, maxY - minY, 1);
    }
    if (any) this.texture.needsUpdate = true;
  }
}
