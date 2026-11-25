// Garment format. One folder per garment in public/garments/<id>/:
//   garment.json  committed: metadata, license, crop, erase/layer polygons, anchors
//   source.*      downloaded by scripts/prepare-garments.sh (git-ignored)
//   cutout.png    background removed, trimmed (git-ignored, regenerated from source + garment.json)
// Coordinates are pixels in cutout.png. Left/right are the wearer's: in a front-view photo the
// wearer's left side is on the image's right, the same as MediaPipe's left landmarks in the camera image.

export type GarmentType = "tshirt" | "shirt" | "hoodie" | "jacket";
export type Sleeve = "half" | "full";
export type Point = [number, number];

export type AnchorName =
  | "neckCenter"
  | "neckLeft"
  | "neckRight"
  | "shoulderLeft"
  | "shoulderRight"
  | "armpitLeft"
  | "armpitRight"
  | "elbowLeft"
  | "elbowRight"
  | "sleeveEndLeft"
  | "sleeveEndRight"
  | "hemLeft"
  | "hemRight"
  | "hoodTop";

export type LayerName = "sleeveLeft" | "sleeveRight" | "hood" | "collar";

export type Garment = {
  id: string;
  name: string;
  type: GarmentType;
  sleeve: Sleeve;
  color: string;
  design: string;
  source: { page: string; image: string; author: string; license: string; attribution: string };
  // Applied to the source image before background removal, in source pixels: [x, y, width, height].
  crop: [number, number, number, number] | null;
  image: { file: string; width: number; height: number } | null;
  // Polygons cut out of the cutout before use (hanger hooks, hands, mannequin necks).
  erase: Point[][];
  // Polygons per layer. The torso layer is everything not inside another layer.
  layers: Partial<Record<LayerName, Point[]>>;
  anchors: Partial<Record<AnchorName, Point>>;
  status: "source" | "cutout" | "ready";
  editSeconds: number | null;
};

const BASE_ANCHORS: AnchorName[] = [
  "neckCenter",
  "neckLeft",
  "neckRight",
  "shoulderLeft",
  "shoulderRight",
  "armpitLeft",
  "armpitRight",
  "sleeveEndLeft",
  "sleeveEndRight",
  "hemLeft",
  "hemRight",
];

export function requiredAnchors(g: Pick<Garment, "type" | "sleeve">): AnchorName[] {
  return [
    ...BASE_ANCHORS,
    ...(g.sleeve === "full" ? (["elbowLeft", "elbowRight"] as const) : []),
    ...(g.type === "hoodie" ? (["hoodTop"] as const) : []),
  ];
}

export function requiredLayers(g: Pick<Garment, "type">): LayerName[] {
  return g.type === "hoodie" ? ["sleeveLeft", "sleeveRight", "hood"] : ["sleeveLeft", "sleeveRight"];
}

export function missing(g: Garment) {
  return {
    anchors: requiredAnchors(g).filter((a) => !g.anchors[a]),
    layers: requiredLayers(g).filter((l) => (g.layers[l]?.length ?? 0) < 3),
  };
}
