export type Rect = { x: number; y: number; width: number; height: number };

// Transparent margin around the content, so clamped texture edges stay transparent.
const PAD = 2;
// Ignores faint background-removal noise far from the garment.
const MIN_ALPHA = 8;
const cache = new WeakMap<HTMLCanvasElement, Rect | null>();

// Padded box around a layer's visible pixels, in cutout pixels. The fit places its mesh over it and maps UVs to it;
// the renderer crops the texture to it. Cached, so the pixels are read once per layer.
export function contentRect(canvas: HTMLCanvasElement): Rect | null {
  const hit = cache.get(canvas);
  if (hit !== undefined) return hit;
  const { width, height } = canvas;
  const data = canvas.getContext("2d")!.getImageData(0, 0, width, height).data;
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width * 4 + 3;
    for (let x = 0; x < width; x++) {
      if (data[row + x * 4] < MIN_ALPHA) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      y1 = y;
    }
  }
  const rect = x1 < 0 ? null : { x: x0 - PAD, y: y0 - PAD, width: x1 - x0 + 1 + 2 * PAD, height: y1 - y0 + 1 + 2 * PAD };
  cache.set(canvas, rect);
  return rect;
}
