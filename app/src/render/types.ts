import type { Garment, LayerName } from "../garment";
import type { Layers } from "../garment-layers";

// Contract between the fitting code, the WebGL garment renderer and the Phase 3 overlay test.
// Positions are canvas pixels in the unmirrored camera image (the same space as the smoothed landmarks
// in main.ts); the view is mirrored only by CSS. UVs are 0..1 within each layer's texture.

export type MeshLayer = "torso" | LayerName;

export type LayerMesh = {
  layer: MeshLayer;
  positions: Float32Array;
  uvs: Float32Array;
  indices: Uint16Array;
  vertexCount: number;
  indexCount: number;
};

export type Fit = {
  visible: boolean;
  // 0..1, for fading the garment in and out as tracking comes and goes.
  alpha: number;
  // Back to front.
  meshes: LayerMesh[];
};

export interface GarmentRenderer {
  readonly canvas: HTMLCanvasElement;
  resize(width: number, height: number): void;
  setGarment(garment: Garment, layers: Layers): void;
  draw(fit: Fit): void;
  // Garment opacity at low resolution for tests: one byte per pixel (0..255), row-major, top-left
  // origin, same unmirrored camera space as positions. Call right after draw() in the same frame.
  readCoverage(out: Uint8Array, width: number, height: number): void;
}
