import { type AnchorName, type Garment, type LayerName, type Point, requiredAnchors } from "../garment";

export type Mode = "anchor" | "layer" | "erase";
export type PolyRef = { layer: LayerName } | { erase: number };
type Snapshot = Pick<Garment, "anchors" | "layers" | "erase"> & { open: PolyRef | null };

const UNDO_LIMIT = 200;

const round = (p: Point): Point => [Math.round(p[0]), Math.round(p[1])];

export function sameRef(a: PolyRef | null, b: PolyRef | null) {
  if (!a || !b) return false;
  return "layer" in a ? "layer" in b && a.layer === b.layer : "erase" in b && a.erase === b.erase;
}

export class Model {
  readonly garment: Garment;
  mode: Mode = "anchor";
  layer: LayerName = "sleeveLeft";
  pending: AnchorName | null = null;
  selectedAnchor: AnchorName | null = null;
  selected: { ref: PolyRef; index: number } | null = null;
  // The polygon being drawn; clicks append to it until it is closed.
  open: PolyRef | null = null;
  dirty = false;
  onChange: (polygons: boolean) => void = () => undefined;
  private readonly history: Snapshot[] = [];

  constructor(garment: Garment) {
    this.garment = garment;
  }

  get canUndo() {
    return this.history.length > 0;
  }

  snapshot() {
    const { anchors, layers, erase } = this.garment;
    this.history.push(structuredClone({ anchors, layers, erase, open: this.open }));
    if (this.history.length > UNDO_LIMIT) this.history.shift();
  }

  undo() {
    const s = this.history.pop();
    if (!s) return false;
    Object.assign(this.garment, { anchors: s.anchors, layers: s.layers, erase: s.erase });
    this.open = s.open;
    this.selected = null;
    this.selectedAnchor = null;
    this.changed(true);
    return true;
  }

  changed(polygons: boolean) {
    this.dirty = true;
    this.onChange(polygons);
  }

  nextAnchor(): AnchorName | null {
    const { anchors } = this.garment;
    return this.pending ?? requiredAnchors(this.garment).find((a) => !anchors[a]) ?? null;
  }

  placeAnchor(p: Point) {
    const name = this.nextAnchor();
    if (!name) return false;
    this.snapshot();
    this.garment.anchors[name] = round(p);
    this.pending = null;
    this.selectedAnchor = name;
    this.changed(false);
    return true;
  }

  moveAnchor(name: AnchorName, p: Point) {
    this.garment.anchors[name] = round(p);
    this.changed(false);
  }

  deleteAnchor() {
    if (!this.selectedAnchor) return false;
    this.snapshot();
    delete this.garment.anchors[this.selectedAnchor];
    this.selectedAnchor = null;
    this.changed(false);
    return true;
  }

  poly(ref: PolyRef) {
    return "layer" in ref ? this.garment.layers[ref.layer] : this.garment.erase[ref.erase];
  }

  editable(): PolyRef[] {
    if (this.mode === "layer") return this.garment.layers[this.layer] ? [{ layer: this.layer }] : [];
    if (this.mode === "erase") return this.garment.erase.map((_, i) => ({ erase: i }));
    return [];
  }

  addPoint(p: Point): string | null {
    const { garment } = this;
    if (this.open) {
      this.snapshot();
      this.poly(this.open)!.push(round(p));
    } else if (this.mode === "layer") {
      if (garment.layers[this.layer]?.length) {
        return `${this.layer} is closed: drag its points, click an edge to insert one, or clear the layer`;
      }
      this.snapshot();
      garment.layers[this.layer] = [round(p)];
      this.open = { layer: this.layer };
    } else {
      this.snapshot();
      garment.erase.push([round(p)]);
      this.open = { erase: garment.erase.length - 1 };
    }
    this.selected = null;
    this.changed(true);
    return null;
  }

  insertPoint(ref: PolyRef, index: number, p: Point) {
    this.snapshot();
    this.poly(ref)!.splice(index, 0, round(p));
    this.selected = { ref, index };
    this.changed(true);
  }

  movePoint(ref: PolyRef, index: number, p: Point) {
    const poly = this.poly(ref);
    if (!poly || index >= poly.length) return;
    poly[index] = round(p);
    this.changed(true);
  }

  deletePoint() {
    let target = this.selected;
    if (!target) {
      const ref = this.open ?? (this.mode === "layer" && this.garment.layers[this.layer] ? { layer: this.layer } : null);
      if (!ref) return false;
      target = { ref, index: this.poly(ref)!.length - 1 };
    }
    this.snapshot();
    const poly = this.poly(target.ref)!;
    poly.splice(target.index, 1);
    if (poly.length === 0) this.remove(target.ref);
    this.selected = null;
    this.changed(true);
    return true;
  }

  closeOpen() {
    if (!this.open) return "";
    const n = this.poly(this.open)!.length;
    if (n < 3) return "A polygon needs at least 3 points";
    this.snapshot();
    this.open = null;
    this.changed(true);
    return `Polygon closed (${n} points)`;
  }

  // Leaving a polygon (mode or layer switch, Escape, save) closes it, or drops it with fewer than 3 points.
  finishOpen() {
    if (!this.open) return;
    if (this.poly(this.open)!.length < 3) this.remove(this.open);
    this.open = null;
    this.selected = null;
    this.onChange(true);
  }

  clearLayer() {
    if (!this.garment.layers[this.layer]) return;
    this.snapshot();
    this.remove({ layer: this.layer });
    this.selected = null;
    this.changed(true);
  }

  deleteErase(index: number) {
    this.snapshot();
    this.remove({ erase: index });
    this.selected = null;
    this.changed(true);
  }

  private remove(ref: PolyRef) {
    if (sameRef(ref, this.open)) this.open = null;
    if ("layer" in ref) {
      delete this.garment.layers[ref.layer];
      return;
    }
    this.garment.erase.splice(ref.erase, 1);
    if (this.open && "erase" in this.open && this.open.erase > ref.erase) this.open = { erase: this.open.erase - 1 };
  }
}
