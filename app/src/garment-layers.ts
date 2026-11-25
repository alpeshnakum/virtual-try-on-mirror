import type { Garment, LayerName, Point } from "./garment";

export const LAYER_NAMES: LayerName[] = ["sleeveLeft", "sleeveRight", "hood", "collar"];

// Every canvas has the cutout's size, so anchors and polygons apply to all of them unchanged.
export type Layers = { torso: HTMLCanvasElement } & Partial<Record<LayerName, HTMLCanvasElement>>;

export async function fetchGarment(id: string): Promise<{ garment: Garment; image: ImageBitmap }> {
  const base = `/garments/${id}/`;
  let garment: Garment;
  try {
    garment = (await (await fetch(`${base}garment.json`, { cache: "no-store" })).json()) as Garment;
  } catch {
    throw new Error(`${id}: garment.json not found`);
  }
  if (!garment.image) throw new Error(`${id}: no cutout yet (status "${garment.status}")`);
  const res = await fetch(base + garment.image.file, { cache: "no-store" });
  if (!res.ok) throw new Error(`${id}: ${garment.image.file} ${res.status}`);
  return { garment, image: await createImageBitmap(await res.blob()) };
}

function blank(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function trace(ctx: CanvasRenderingContext2D, poly: Point[]) {
  ctx.beginPath();
  for (const [x, y] of poly) ctx.lineTo(x, y);
  ctx.closePath();
}

export function applyErase(garment: Garment, image: ImageBitmap | HTMLCanvasElement) {
  const canvas = blank(image.width, image.height);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(image, 0, 0);
  ctx.globalCompositeOperation = "destination-out";
  for (const poly of garment.erase) {
    if (poly.length < 3) continue;
    trace(ctx, poly);
    ctx.fill();
  }
  return canvas;
}

export function splitLayers(garment: Garment, erased: HTMLCanvasElement): Layers {
  const torso = blank(erased.width, erased.height);
  const torsoCtx = torso.getContext("2d")!;
  torsoCtx.drawImage(erased, 0, 0);
  torsoCtx.globalCompositeOperation = "destination-out";
  const layers: Layers = { torso };
  for (const name of LAYER_NAMES) {
    const poly = garment.layers[name];
    if (!poly || poly.length < 3) continue;
    const canvas = blank(erased.width, erased.height);
    const ctx = canvas.getContext("2d")!;
    trace(ctx, poly);
    ctx.clip();
    ctx.drawImage(erased, 0, 0);
    trace(torsoCtx, poly);
    torsoCtx.fill();
    layers[name] = canvas;
  }
  return layers;
}

export async function loadGarment(id: string): Promise<{ garment: Garment; layers: Layers }> {
  const { garment, image } = await fetchGarment(id);
  const layers = splitLayers(garment, applyErase(garment, image));
  image.close();
  return { garment, layers };
}
