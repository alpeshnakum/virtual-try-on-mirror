import {
  ACESFilmicToneMapping,
  CylinderGeometry,
  DirectionalLight,
  HemisphereLight,
  MathUtils,
  Mesh,
  OrthographicCamera,
  PMREMGenerator,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { State } from "../body-state";
import { FIT, TRY_ON_3D } from "../config";
import { Hands } from "./hands";
import type { GarmentModelMeta } from "./model-meta";
import { Poser } from "./pose";
import { buildRig, occluderMaterial, type Rig } from "./rig";

// 3D try-on: a prepared garment model (public/models3d/), rigged at load time and posed on the landmarks every
// frame, drawn on a transparent canvas stacked over the camera view like the 2D garment canvas.
export class TryOn3D {
  shownId: string | null = null;
  name = "";
  private readonly canvas: HTMLCanvasElement;
  private readonly onName: (text: string) => void;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  // Canvas pixels, y up: a point (x, −y, z) lands on canvas pixel (x, y) whatever its depth.
  private readonly camera = new OrthographicCamera(0, 1, 0, -1, -1e5, 1e5);
  private readonly occluder = occluderMaterial();
  private readonly head: Mesh;
  private readonly jaw: Mesh;
  private readonly neck: Mesh;
  private readonly poser = new Poser();
  private readonly hands: Hands;
  private readonly loader = new GLTFLoader();
  private rig: Rig | null = null;
  private ids: string[] = [];
  private index = 0;
  private request = 0;
  private width = 0;
  private height = 0;
  private alpha = 0;
  private opacity = -1;
  private placed = false;
  private lastMs = 0;
  private sinceTracked = Infinity;

  // `view`: the canvas the camera image is drawn on each frame, before update().
  constructor(canvas: HTMLCanvasElement, view: HTMLCanvasElement, onName: (text: string) => void) {
    this.canvas = canvas;
    this.onName = onName;
    this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(1);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.outputColorSpace = SRGBColorSpace;

    const pmrem = new PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.45;
    pmrem.dispose();
    this.scene.add(new HemisphereLight(0xffffff, 0x3a3a3a, 0.9));
    // From above and in front, a little to the camera image's left (the mirror view's right).
    const key = new DirectionalLight(0xffffff, 1.4);
    key.position.set(-0.35, 1, 1.2);
    this.scene.add(key);

    const sphere = new SphereGeometry(1, 24, 16);
    this.head = new Mesh(sphere, this.occluder);
    this.jaw = new Mesh(sphere, this.occluder);
    this.neck = new Mesh(new CylinderGeometry(1, 1, 1, 16), this.occluder);
    for (const mesh of [this.head, this.jaw, this.neck]) {
      mesh.frustumCulled = false;
      this.scene.add(mesh);
    }
    this.hands = new Hands(view, this.scene);
  }

  resize(width: number, height: number) {
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this.renderer.setSize(Math.round(width * TRY_ON_3D.renderScale), Math.round(height * TRY_ON_3D.renderScale), false);
    this.camera.right = width;
    this.camera.bottom = -height;
    this.camera.updateProjectionMatrix();
  }

  async loadCatalog() {
    this.ids = (await (await fetch("/models3d/index.json", { cache: "no-store" })).json()) as string[];
    this.index = Math.max(this.ids.indexOf(new URLSearchParams(location.search).get("model") ?? ""), 0);
    if (this.ids.length) await this.show(this.index);
    else this.onName("No 3D models");
  }

  step(delta: number) {
    if (this.ids.length < 2) return;
    this.index = (this.index + delta + this.ids.length) % this.ids.length;
    void this.show(this.index);
  }

  // The old model stays on screen until the new one is rigged and its shaders are compiled; a newer switch
  // cancels an older one.
  private async show(index: number) {
    const id = this.ids[index];
    const request = ++this.request;
    try {
      const meta = (await (await fetch(`/models3d/${id}.json`, { cache: "no-store" })).json()) as GarmentModelMeta;
      const gltf = await this.loader.loadAsync(meta.file);
      if (request !== this.request) return;
      const rig = buildRig(gltf.scene, meta, this.occluder);
      await this.renderer.compileAsync(rig.root, this.camera, this.scene);
      if (request !== this.request) {
        rig.dispose();
        return;
      }
      if (this.rig) {
        this.scene.remove(this.rig.root);
        this.rig.dispose();
      }
      this.rig = rig;
      this.scene.add(rig.root);
      this.poser.reset();
      this.shownId = id;
      this.name = meta.name;
      this.onName(meta.name);
    } catch (error) {
      if (request === this.request) this.onName(`3D model failed: ${error}`);
      console.error(error);
    }
  }

  // `image`: smoothed landmarks in canvas pixels; `world`: smoothed world landmarks in millimetres. Turned bodies
  // ("sideways") keep the garment on: the 3D model shows its side.
  update(image: Float32Array, world: Float32Array, visibility: Float32Array, state: State, timeMs: number, show: boolean) {
    const dt = this.lastMs ? MathUtils.clamp(timeMs - this.lastMs, 0, 100) : 0;
    this.lastMs = timeMs;
    const tracked = state === "tracked" || state === "sideways";
    this.sinceTracked = tracked ? 0 : this.sinceTracked + dt;
    const rig = this.rig;
    if (rig && state !== "none" && this.poser.update(rig, image, world, visibility)) {
      this.placed = true;
      this.poser.placeHead(this.head, this.jaw, this.neck);
      this.hands.update(this.poser, image, visibility, this.width, this.height);
    } else {
      this.hands.hide();
    }
    const want = show && this.placed && (tracked || (state === "partial" && this.sinceTracked < FIT.partialGraceMs));
    this.alpha = MathUtils.clamp(this.alpha + (want ? dt / FIT.fadeInMs : -dt / FIT.fadeOutMs), 0, 1);
    if (this.alpha !== this.opacity) {
      this.opacity = this.alpha;
      this.canvas.style.opacity = String(this.alpha);
    }
    if (this.alpha > 0) this.renderer.render(this.scene, this.camera);
  }
}
