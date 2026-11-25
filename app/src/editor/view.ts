import type { AnchorName, Point } from "../garment";
import { LAYER_NAMES } from "../garment-layers";
import { ANCHORS, ERASE_COLOR, LAYERS, anchorColor } from "./hints";
import { type Model, type PolyRef, sameRef } from "./model";

const HIT_PX = 9;
const DRAG_PX = 3;
const MIN_ZOOM = 0.05;
const MAX_ZOOM = 32;

type Drag =
  | { kind: "pan"; start: Point; panX: number; panY: number }
  | { kind: "anchor"; start: Point; moved: boolean; name: AnchorName }
  | { kind: "point"; start: Point; moved: boolean; ref: PolyRef; index: number };

const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function segmentDist(p: Point, a: Point, b: Point) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return dist(p, [a[0] + t * dx, a[1] + t * dy]);
}

export class View {
  model: Model | null = null;
  zoom = 1;
  onMessage: (text: string) => void = () => undefined;
  onCursor: (p: Point | null) => void = () => undefined;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly checker: CanvasPattern;
  private image: HTMLCanvasElement | null = null;
  private panX = 0;
  private panY = 0;
  private drag: Drag | null = null;
  private space = false;
  private mouse: Point | null = null;
  private queued = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d")!;
    const tile = document.createElement("canvas");
    tile.width = tile.height = 16;
    const t = tile.getContext("2d")!;
    t.fillStyle = "#3b3f47";
    t.fillRect(0, 0, 16, 16);
    t.fillStyle = "#2b2e34";
    t.fillRect(0, 0, 8, 8);
    t.fillRect(8, 8, 8, 8);
    this.checker = this.ctx.createPattern(tile, "repeat")!;

    canvas.addEventListener("mousedown", (e) => this.down(e));
    window.addEventListener("mousemove", (e) => this.move(e));
    window.addEventListener("mouseup", () => this.up());
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.zoomAt(this.local(e), Math.exp(-e.deltaY * 0.0015));
      },
      { passive: false },
    );
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement!);
  }

  get dragging() {
    return this.drag !== null && this.drag.kind !== "pan";
  }

  setImage(image: HTMLCanvasElement) {
    this.image = image;
  }

  setSpace(down: boolean) {
    this.space = down;
    this.updateCursor();
  }

  fit() {
    const { image } = this;
    const box = this.canvas.parentElement!;
    if (!image) return;
    this.zoom = Math.min(box.clientWidth / image.width, box.clientHeight / image.height) * 0.94;
    this.panX = (box.clientWidth - image.width * this.zoom) / 2;
    this.panY = (box.clientHeight - image.height * this.zoom) / 2;
    this.requestRender();
  }

  requestRender() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      this.render();
    });
  }

  private resize() {
    const box = this.canvas.parentElement!;
    const dpr = devicePixelRatio;
    this.canvas.width = Math.round(box.clientWidth * dpr);
    this.canvas.height = Math.round(box.clientHeight * dpr);
    this.render();
  }

  private zoomAt(s: Point, factor: number) {
    const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.zoom * factor));
    const k = zoom / this.zoom;
    this.panX = s[0] - (s[0] - this.panX) * k;
    this.panY = s[1] - (s[1] - this.panY) * k;
    this.zoom = zoom;
    this.onCursor(this.toImage(s));
    this.requestRender();
  }

  private local(e: MouseEvent): Point {
    const r = this.canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  private toImage(s: Point): Point {
    return [(s[0] - this.panX) / this.zoom, (s[1] - this.panY) / this.zoom];
  }

  private toScreen(p: Point): Point {
    return [p[0] * this.zoom + this.panX, p[1] * this.zoom + this.panY];
  }

  private down(e: MouseEvent) {
    const s = this.local(e);
    if (e.button === 1 || e.button === 2 || (e.button === 0 && this.space)) {
      e.preventDefault();
      this.drag = { kind: "pan", start: s, panX: this.panX, panY: this.panY };
      this.updateCursor();
      return;
    }
    const m = this.model;
    if (e.button !== 0 || !m) return;
    const p = this.toImage(s);
    if (m.mode === "anchor") {
      const hit = m.pending ? null : this.hitAnchor(m, s);
      if (hit) {
        m.selectedAnchor = hit;
        this.drag = { kind: "anchor", start: s, moved: false, name: hit };
        m.onChange(false);
      } else if (!m.placeAnchor(p)) {
        this.onMessage("All anchors are placed: drag one to move it, or pick a name in the list to re-place it");
      }
      return;
    }
    if (m.open && e.detail >= 2) return this.onMessage(m.closeOpen());
    const hit = this.hitPoint(m, s);
    if (hit) {
      if (hit.index === 0 && sameRef(hit.ref, m.open)) return this.onMessage(m.closeOpen());
      m.selected = hit;
      this.drag = { kind: "point", start: s, moved: false, ...hit };
      m.onChange(false);
      return;
    }
    const edge = m.open ? null : this.hitEdge(m, s);
    if (edge) {
      m.insertPoint(edge.ref, edge.index, p);
      this.drag = { kind: "point", start: s, moved: true, ...edge };
      return;
    }
    const error = m.addPoint(p);
    if (error) this.onMessage(error);
  }

  private move(e: MouseEvent) {
    const s = this.local(e);
    const d = this.drag;
    const m = this.model;
    this.mouse = d || e.target === this.canvas ? s : null;
    if (d?.kind === "pan") {
      this.panX = d.panX + s[0] - d.start[0];
      this.panY = d.panY + s[1] - d.start[1];
    } else if (d && m && (d.moved || dist(s, d.start) >= DRAG_PX)) {
      if (!d.moved) m.snapshot();
      d.moved = true;
      const p = this.toImage(s);
      if (d.kind === "anchor") m.moveAnchor(d.name, p);
      else m.movePoint(d.ref, d.index, p);
    }
    this.onCursor(this.mouse && this.toImage(this.mouse));
    this.updateCursor();
    this.requestRender();
  }

  private up() {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    if (d.kind === "point" && d.moved) this.model?.onChange(true);
    this.updateCursor();
  }

  private updateCursor() {
    const m = this.model;
    const s = this.mouse;
    let cursor = "crosshair";
    if (this.drag?.kind === "pan") cursor = "grabbing";
    else if (this.space) cursor = "grab";
    else if (this.drag) cursor = "move";
    else if (m && s && (m.mode === "anchor" ? !m.pending && this.hitAnchor(m, s) : this.hitPoint(m, s))) cursor = "move";
    this.canvas.style.cursor = cursor;
  }

  private hitAnchor(m: Model, s: Point) {
    let best: AnchorName | null = null;
    let bestDist = HIT_PX;
    for (const name of Object.keys(m.garment.anchors) as AnchorName[]) {
      const d = dist(this.toScreen(m.garment.anchors[name]!), s);
      if (d < bestDist) [best, bestDist] = [name, d];
    }
    return best;
  }

  private hitPoint(m: Model, s: Point) {
    let best: { ref: PolyRef; index: number } | null = null;
    let bestDist = HIT_PX;
    for (const ref of m.editable()) {
      const poly = m.poly(ref)!;
      for (let index = 0; index < poly.length; index++) {
        const d = dist(this.toScreen(poly[index]), s);
        if (d < bestDist) [best, bestDist] = [{ ref, index }, d];
      }
    }
    return best;
  }

  private hitEdge(m: Model, s: Point) {
    for (const ref of m.editable()) {
      const poly = m.poly(ref)!;
      if (poly.length < 3) continue;
      for (let i = 0; i < poly.length; i++) {
        const a = this.toScreen(poly[i]);
        const b = this.toScreen(poly[(i + 1) % poly.length]);
        if (segmentDist(s, a, b) < HIT_PX) return { ref, index: i + 1 };
      }
    }
    return null;
  }

  render() {
    const { ctx, canvas, image } = this;
    const m = this.model;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#101216";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (!m || !image) return;
    const dpr = devicePixelRatio;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const w = image.width * this.zoom;
    const h = image.height * this.zoom;
    ctx.fillStyle = this.checker;
    ctx.fillRect(this.panX, this.panY, w, h);
    ctx.imageSmoothingEnabled = this.zoom < 2;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, this.panX, this.panY, w, h);

    const g = m.garment;
    for (const name of LAYER_NAMES) {
      const poly = g.layers[name];
      if (!poly?.length) continue;
      const active = m.mode === "layer" && m.layer === name;
      this.drawPoly(m, { layer: name }, poly, LAYERS[name].color, active ? 0.32 : 0.16, active, false);
    }
    const erasing = m.mode === "erase";
    g.erase.forEach((poly, i) => this.drawPoly(m, { erase: i }, poly, ERASE_COLOR, erasing ? 0.18 : 0, erasing, true));

    if (m.open && this.mouse && !this.drag) {
      const poly = m.poly(m.open)!;
      const [x, y] = this.toScreen(poly[poly.length - 1]);
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.7)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(this.mouse[0], this.mouse[1]);
      ctx.lineTo(...this.toScreen(poly[0]));
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.font = "600 12px system-ui, sans-serif";
    ctx.globalAlpha = m.mode === "anchor" ? 1 : 0.55;
    for (const name of Object.keys(g.anchors) as AnchorName[]) {
      const [x, y] = this.toScreen(g.anchors[name]!);
      const selected = m.selectedAnchor === name || m.pending === name;
      ctx.beginPath();
      ctx.arc(x, y, selected ? 7 : 5, 0, Math.PI * 2);
      ctx.fillStyle = anchorColor(name);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = selected ? "#fff" : "#000";
      ctx.stroke();
      this.label(ANCHORS[name].label, x + 9, y - 9, anchorColor(name));
    }
    ctx.globalAlpha = 1;
    const next = m.mode === "anchor" ? m.nextAnchor() : null;
    if (next && this.mouse && !this.drag && !this.space) {
      this.label(`${m.pending ? "re-place" : "next"}: ${ANCHORS[next].label}`, this.mouse[0] + 14, this.mouse[1] + 22, anchorColor(next));
    }
  }

  private label(text: string, x: number, y: number, color: string) {
    const { ctx } = this;
    const w = ctx.measureText(text).width + 8;
    ctx.fillStyle = "rgba(0, 0, 0, 0.75)";
    ctx.fillRect(x, y - 13, w, 17);
    ctx.fillStyle = color;
    ctx.fillText(text, x + 4, y);
  }

  private drawPoly(m: Model, ref: PolyRef, poly: Point[], color: string, fill: number, points: boolean, dashed: boolean) {
    const { ctx } = this;
    const open = sameRef(ref, m.open);
    ctx.beginPath();
    for (const p of poly) ctx.lineTo(...this.toScreen(p));
    if (!open) ctx.closePath();
    if (!open && fill) {
      ctx.globalAlpha = fill;
      ctx.fillStyle = color;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.setLineDash(dashed ? [6, 4] : []);
    ctx.lineWidth = points ? 2 : 1.2;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.setLineDash([]);
    if (!points) return;
    poly.forEach((p, index) => {
      const [x, y] = this.toScreen(p);
      const selected = m.selected?.index === index && sameRef(m.selected.ref, ref);
      const r = selected ? 5 : 3.5;
      ctx.fillStyle = selected ? "#fff" : color;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      ctx.strokeStyle = "#000";
      ctx.lineWidth = 1;
      ctx.strokeRect(x - r, y - r, r * 2, r * 2);
      if (open && index === 0) {
        ctx.strokeStyle = "#fff";
        ctx.strokeRect(x - 7, y - 7, 14, 14);
      }
    });
  }
}
