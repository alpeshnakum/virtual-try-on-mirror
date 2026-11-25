import { REALISTIC } from "../config";
import type { Garment } from "../garment";
import { applyErase, fetchGarment } from "../garment-layers";

export type Reference = { image: Blob; prompt: string };

const TYPE_WORD: Record<Garment["type"], string> = { tshirt: "t-shirt", shirt: "shirt", hoodie: "hoodie", jacket: "jacket" };
const cache = new Map<string, Promise<Reference>>();

// Decart works best with the garment alone on plain white and a prompt that names the region and only what the
// photo shows ("Substitute the upper body garment with ...").
export function garmentReference(id: string) {
  let ref = cache.get(id);
  if (!ref) {
    ref = build(id);
    cache.set(id, ref);
    ref.catch(() => cache.delete(id));
  }
  return ref;
}

async function build(id: string): Promise<Reference> {
  const { garment, image } = await fetchGarment(id);
  const erased = applyErase(garment, image);
  image.close();
  const size = REALISTIC.imageSize;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, size, size);
  const scale = (size * 0.9) / Math.max(erased.width, erased.height);
  const w = erased.width * scale;
  const h = erased.height * scale;
  ctx.drawImage(erased, (size - w) / 2, (size - h) / 2, w, h);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
  if (!blob) throw new Error(`${id}: could not encode the garment image`);
  return { image: blob, prompt: describe(garment) };
}

function describe(g: Garment) {
  const color = g.color.trim();
  const article = /^[aeiou]/i.test(color) ? "an" : "a";
  const sleeve = g.sleeve === "half" ? "short-sleeve" : "long-sleeve";
  const design = g.design && g.design !== "plain" ? `, ${g.design}` : "";
  const closed = g.type === "shirt" || g.type === "jacket" ? ", worn closed" : "";
  return `Substitute the upper body garment with ${article} ${color} ${sleeve} ${TYPE_WORD[g.type]}${design}${closed}.`;
}
