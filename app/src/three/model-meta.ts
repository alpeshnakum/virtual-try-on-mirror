// 3D garment test (three.js). One JSON per model in public/models3d/<id>.json, next to its prepared .glb
// (git-ignored). Written by tools/prepare-model (offline), read by the runtime.
//
// Canonical frame, after applying `transform` to the raw model: metres, +Y up, the garment's front faces +Z
// (towards the camera), the wearer's left is +X (so it appears on the right of the unmirrored camera image,
// like MediaPipe's left landmarks). The garment is centred so x = 0 is its middle and y = 0 its hem line.

export type Vec3 = [number, number, number];

export type ModelAnchor =
  | "neck"
  | "shoulderLeft"
  | "shoulderRight"
  | "armpitLeft"
  | "armpitRight"
  | "elbowLeft"
  | "elbowRight"
  | "cuffLeft"
  | "cuffRight"
  | "hemLeft"
  | "hemRight"
  | "hoodTop";

export type GarmentModelMeta = {
  id: string;
  name: string;
  // Prepared model served from public/, e.g. "/models3d/coat-leather.glb".
  file: string;
  source: { file: string; origin: string; author: string; license: string; attribution: string };
  // Raw model → canonical frame: rotate (XYZ Euler, degrees), then scale, then translate (metres).
  transform: { rotation: Vec3; scale: number; translation: Vec3 };
  // Canonical-frame points. Shoulders are the outer ends of the shoulder seams, elbows and cuffs the centres of
  // the sleeve cross-sections, hem corners the bottom side corners. hoodTop only for hoods.
  anchors: Partial<Record<ModelAnchor, Vec3>>;
  // Vertex count after preparation (for performance budgeting).
  vertices: number;
};
