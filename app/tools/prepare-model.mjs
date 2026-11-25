import { mkdirSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { Logger, MathUtils, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { clearNodeTransform, flatten, join, prune, simplify, transformMesh, weld } from "@gltf-transform/functions";
import { MeshoptSimplifier } from "meshoptimizer";

// Prepares the 3D test garments: bakes the canonical transform (src/three/model-meta.ts) into the vertices, so the
// runtime uses transform = identity, simplifies to the vertex budget and writes public/models3d/<id>.glb + <id>.json.
// usage: node tools/prepare-model.mjs [coat.glb] [hoodie.glb]
//
// Source anchors are in the source scene's frame (node transforms applied) and were measured on the geometry:
// shoulders = outer ends of the shoulder seams (hoodie: top of the armhole UV seam; coat: where the front-view
// shoulder contour turns 45° into the sleeve), armpits = top of the gap between sleeve and side, elbows = bend of the
// sleeve centre line (two-segment fit of cross-section centres), cuffs = centre of the cross-section at the sleeve end.
// They must be re-measured if a source file changes.
const root = fileURLToPath(new URL("..", import.meta.url));
const MAX_VERTICES = 40000;
const SHOULDER_WIDTH = 0.47;

const MODELS = [
  {
    id: "coat-leather",
    name: "Leather coat",
    path: process.argv[2] ?? `${root}../Coat leather.glb`,
    source: {
      origin: "Tripo (AI image-to-3D)",
      author: "unknown (generated with Tripo)",
      license: "unknown (Tripo output; owner to confirm)",
      attribution: "Generated with Tripo AI",
    },
    // Unit-normalised (height 1): scaled so the shoulder seams are SHOULDER_WIDTH apart.
    rotation: [0, 0, 0],
    // x centre, hem line, mid-depth of the chest at x = 0.
    centre: [0, 0, 0.0085],
    anchors: {
      neck: [0, 0.78, 0.133],
      shoulderLeft: [0.27, 0.854, -0.046],
      shoulderRight: [-0.262, 0.856, -0.044],
      armpitLeft: [0.212, 0.555, 0.001],
      armpitRight: [-0.212, 0.577, -0.037],
      elbowLeft: [0.327, 0.44, -0.002],
      elbowRight: [-0.316, 0.42, 0.01],
      cuffLeft: [0.372, 0.103, 0.19],
      cuffRight: [-0.368, 0.097, 0.188],
      hemLeft: [0.27, 0, 0.02],
      hemRight: [-0.276, 0, -0.045],
    },
  },
  {
    id: "hoodie",
    name: "Hoodie",
    path: process.argv[3] ?? `${root}../hoodie.glb`,
    source: {
      origin: "https://sketchfab.com/3d-models/hoodie-2c674228f1e946b5b8f508f8f818e130",
      author: "yogaminggames",
      license: "CC-BY-4.0",
      attribution:
        '"Hoodie" (https://sketchfab.com/3d-models/hoodie-2c674228f1e946b5b8f508f8f818e130) by yogaminggames, licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)',
    },
    // Marvelous Designer export: the node transforms already give metres, real size.
    rotation: [0, 0, 0],
    scale: 1,
    centre: [0, 0.973, 0.0125],
    anchors: {
      neck: [0, 1.582, 0.096],
      shoulderLeft: [0.263, 1.577, -0.031],
      shoulderRight: [-0.275, 1.568, -0.043],
      armpitLeft: [0.225, 1.347, -0.006],
      armpitRight: [-0.236, 1.344, -0.006],
      elbowLeft: [0.386, 1.305, -0.033],
      elbowRight: [-0.396, 1.297, -0.028],
      cuffLeft: [0.597, 1.126, 0.075],
      cuffRight: [-0.597, 1.127, 0.074],
      hemLeft: [0.207, 0.99, -0.01],
      hemRight: [-0.203, 0.99, -0.015],
      hoodTop: [0.005, 1.754, -0.111],
    },
  },
];

const KEEP_ATTRIBUTES = new Set(["POSITION", "NORMAL", "TEXCOORD_0"]);
const round = (v) => Math.round(v * 1e4) / 1e4;

function eulerQuat([x, y, z]) {
  const r = Math.PI / 360;
  const [c1, c2, c3, s1, s2, s3] = [Math.cos(x * r), Math.cos(y * r), Math.cos(z * r), Math.sin(x * r), Math.sin(y * r), Math.sin(z * r)];
  return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 + s1 * s2 * c3, c1 * c2 * c3 - s1 * s2 * s3];
}

function apply(m, [x, y, z]) {
  return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
}

const vertexCount = (doc) =>
  doc.getRoot().listMeshes().flatMap((mesh) => mesh.listPrimitives()).reduce((n, prim) => n + prim.getAttribute("POSITION").getCount(), 0);

await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).setLogger(new Logger(Logger.Verbosity.WARN));
mkdirSync(`${root}public/models3d`, { recursive: true });

for (const model of MODELS) {
  const doc = await io.read(model.path);
  const sourceVertices = vertexCount(doc);
  for (const extension of doc.getRoot().listExtensionsUsed()) extension.dispose();
  for (const prim of doc.getRoot().listMeshes().flatMap((mesh) => mesh.listPrimitives())) {
    for (const semantic of prim.listSemantics()) if (!KEEP_ATTRIBUTES.has(semantic)) prim.setAttribute(semantic, null);
  }
  await doc.transform(flatten());
  for (const node of doc.getRoot().listNodes()) if (node.getMesh()) clearNodeTransform(node);
  await doc.transform(join(), weld());

  const rotation = MathUtils.compose([0, 0, 0], eulerQuat(model.rotation), [1, 1, 1], []);
  const rotated = (p) => apply(rotation, p);
  const { shoulderLeft, shoulderRight } = model.anchors;
  const scale = model.scale ?? SHOULDER_WIDTH / Math.hypot(...rotated(shoulderLeft).map((v, i) => v - rotated(shoulderRight)[i]));
  const translation = rotated(model.centre).map((v) => -v * scale);
  const matrix = MathUtils.compose(translation, eulerQuat(model.rotation), [scale, scale, scale], []);
  for (const mesh of doc.getRoot().listMeshes()) transformMesh(mesh, matrix);

  const welded = vertexCount(doc);
  if (welded > MAX_VERTICES) {
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: (MAX_VERTICES * 0.95) / welded, error: 0.01 }));
  }
  await doc.transform(prune({ keepAttributes: true }));
  for (const node of doc.getRoot().listNodes()) node.setName(model.id);
  for (const mesh of doc.getRoot().listMeshes()) mesh.setName(model.id);
  doc.getRoot().getAsset().copyright = model.source.attribution;
  await io.write(`${root}public/models3d/${model.id}.glb`, doc);

  const vertices = vertexCount(doc);
  const meta = {
    id: model.id,
    name: model.name,
    file: `/models3d/${model.id}.glb`,
    source: { file: basename(model.path), ...model.source },
    transform: { rotation: [0, 0, 0], scale: 1, translation: [0, 0, 0] },
    anchors: Object.fromEntries(Object.entries(model.anchors).map(([name, p]) => [name, apply(matrix, p).map(round)])),
    vertices,
  };
  const json = JSON.stringify(meta, null, 2).replace(/\[\s+([-\d.,\s]+?)\s+\]/g, (_, list) => `[${list.split(/,\s*/).join(", ")}]`);
  writeFileSync(`${root}public/models3d/${model.id}.json`, `${json}\n`);
  console.log(
    `${model.id}: ${sourceVertices} → ${welded} welded → ${vertices} vertices; source → canonical: rotation ${model.rotation}, ` +
      `scale ${scale.toFixed(4)}, translation ${translation.map((v) => v.toFixed(4))}`,
  );
}
