import { type AnchorName, type Garment, type LayerName, missing, requiredAnchors, requiredLayers } from "../garment";
import { applyErase, fetchGarment, LAYER_NAMES, type Layers, splitLayers } from "../garment-layers";
import { ANCHORS, ERASE_HINT, LAYERS, anchorColor } from "./hints";
import { type Mode, Model } from "./model";
import { Preview } from "./preview";
import { View } from "./view";

// Editing time only counts while the user was active in the last IDLE_MS.
const IDLE_MS = 30_000;
const GATE_SECONDS = 10 * 60;

const $ = (id: string) => document.getElementById(id)!;
const listEl = $("garments");
const infoEl = $("info");
const toolEl = $("tool");
const hintEl = $("hint");
const messageEl = $("message");
const coordsEl = $("coords");
const timerEl = $("timer");
const saveBtn = $("save") as HTMLButtonElement;
const undoBtn = $("undo") as HTMLButtonElement;
const armInput = $("arm") as HTMLInputElement;

const view = new View($("canvas") as HTMLCanvasElement);
const preview = new Preview($("preview") as HTMLCanvasElement);
const summaries = new Map<string, Garment | string>();
let ids: string[] = [];
let currentId = "";
let model: Model | null = null;
let image: ImageBitmap | null = null;
let layers: Layers | null = null;
let layersDirty = false;
let queued = false;
let lastInput = 0;
const rendered = new Map<HTMLElement, string>();

const esc = (s: unknown) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const clock = () => new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const say = (text: string) => (messageEl.textContent = text);

function setHtml(el: HTMLElement, html: string) {
  if (rendered.get(el) === html) return;
  rendered.set(el, html);
  el.innerHTML = html;
}

function update(polygons = false) {
  if (polygons) layersDirty = true;
  if (queued) return;
  queued = true;
  requestAnimationFrame(frame);
}

function rebuild() {
  if (!model || !image) return;
  const erased = applyErase(model.garment, image);
  layers = splitLayers(model.garment, erased);
  view.setImage(erased);
  layersDirty = false;
}

function frame() {
  queued = false;
  if (layersDirty && !view.dragging) rebuild();
  view.render();
  preview.render(model?.garment ?? null, layers, Number(armInput.value));
  $("armValue").textContent = `${armInput.value}°`;
  renderList();
  renderInfo();
  renderTool();
  renderToolbar();
}

function renderList() {
  setHtml(
    listEl,
    ids
      .map((id) => {
        const g = summaries.get(id);
        const meta = typeof g === "object" ? `${g.type} · ${g.sleeve} · ${g.status}` : (g ?? "loading…");
        const name = typeof g === "object" ? g.name : id;
        return `<li data-id="${esc(id)}" class="${id === currentId ? "active" : ""}"><b>${esc(name)}</b><small>${esc(meta)}</small></li>`;
      })
      .join("") || "<li class=empty>No garments yet: run the garment pipeline first.</li>",
  );
}

function renderInfo() {
  if (!model) return setHtml(infoEl, "");
  const g = model.garment;
  const m = missing(g);
  const row = (k: string, v: string) => `<dt>${k}</dt><dd>${v}</dd>`;
  setHtml(
    infoEl,
    `<dl>${[
      row("Name", esc(g.name)),
      row("Id", esc(g.id)),
      row("Type", `${esc(g.type)} · ${esc(g.sleeve)} sleeve`),
      row("Image", g.image ? `${g.image.width}×${g.image.height}` : "none"),
      row("License", esc(g.source.license)),
      row("Credit", esc(g.source.attribution || g.source.author)),
      row("Source", `<a href="${esc(g.source.page)}" target="_blank" rel="noreferrer">${esc(g.source.page)}</a>`),
      row("Status", `${esc(g.status)}${model.dirty ? " · <span class=warn>unsaved changes</span>" : ""}`),
    ].join("")}</dl>
    <h3>Missing</h3>
    ${
      m.anchors.length || m.layers.length
        ? `<p class=missing>${[...m.anchors, ...m.layers.map((l) => `layer ${l}`)].map(esc).join(", ")}</p>`
        : `<p class=ok>Nothing missing: saves as ready</p>`
    }`,
  );
}

function renderTool() {
  if (!model) return setHtml(toolEl, "");
  const g = model.garment;
  let html = "";
  if (model.mode === "anchor") {
    const next = model.nextAnchor();
    const rows = requiredAnchors(g).map((a) => {
      const cls = [g.anchors[a] ? "done" : "", a === next ? "next" : "", a === model!.pending ? "pending" : ""].join(" ");
      return `<li data-anchor="${a}" class="${cls}"><i style="background:${anchorColor(a)}"></i><span>${a}</span><small>${ANCHORS[a].label}</small><em>${g.anchors[a] ? "placed" : "missing"}</em></li>`;
    });
    html = `<h2>Anchors</h2><ol class=anchors>${rows.join("")}</ol>
      <p class=tip>Click a name, then the image, to re-place it. Drag an anchor to move it. Backspace deletes the selected one.</p>`;
  } else if (model.mode === "layer") {
    const required = requiredLayers(g);
    const buttons = LAYER_NAMES.map((l) => {
      const n = g.layers[l]?.length ?? 0;
      const state = n >= 3 ? `${n} points` : required.includes(l) ? "required" : "optional";
      return `<button data-layer="${l}" class="${l === model!.layer ? "active" : ""}"><i style="background:${LAYERS[l].color}"></i>${l}<small>${state}</small></button>`;
    });
    html = `<h2>Layers</h2><div class=layers>${buttons.join("")}</div>
      <p class=tip>${LAYERS[model.layer].hint}</p>
      <button data-action="clear-layer">Clear ${model.layer}</button>`;
  } else {
    const rows = g.erase.map(
      (p, i) => `<li>Polygon ${i + 1} · ${p.length} points <button data-erase="${i}">Delete</button></li>`,
    );
    html = `<h2>Erase</h2><p class=tip>${ERASE_HINT}</p><ol class=erase>${rows.join("") || "<li>No erase polygons</li>"}</ol>`;
  }
  setHtml(toolEl, html);
}

function hintText(m: Model) {
  if (m.mode === "anchor") {
    const next = m.nextAnchor();
    if (!next) return "All anchors placed. Drag to adjust, or click a name in the list to re-place it.";
    return `${m.pending ? "Re-place" : "Next"}: <b>${next}</b> · ${ANCHORS[next].hint}`;
  }
  const what = m.mode === "layer" ? `<b>${m.layer}</b>` : "<b>erase</b>";
  const action = m.open
    ? "Click to add points · Enter, double-click or click the first point to close · Backspace removes the last point"
    : "Click to start a polygon · drag points · click an edge to insert a point · Backspace deletes the selected point";
  return `${what} · ${action}`;
}

function renderToolbar() {
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-mode]")) {
    b.classList.toggle("active", b.dataset.mode === model?.mode);
    b.disabled = !model;
  }
  undoBtn.disabled = !model?.canUndo;
  saveBtn.disabled = !model;
  saveBtn.textContent = model?.dirty ? "Save *" : "Save";
  setHtml(hintEl, model ? hintText(model) : "Pick a garment on the left.");
  renderTimer();
}

function renderTimer() {
  const s = model?.garment.editSeconds ?? 0;
  timerEl.textContent = `Edit time ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  timerEl.classList.toggle("over", s > GATE_SECONDS);
}

function setMode(mode: Mode) {
  if (!model) return;
  model.finishOpen();
  model.mode = mode;
  model.pending = model.selectedAnchor = null;
  model.selected = null;
  update();
}

async function select(id: string) {
  if (id === currentId && model) return;
  if (model?.dirty && !confirm(`Discard unsaved changes to ${currentId}?`)) return;
  say(`Loading ${id}…`);
  try {
    const loaded = await fetchGarment(id);
    const next = new Model(loaded.garment);
    if (model) [next.mode, next.layer] = [model.mode, model.layer];
    next.onChange = update;
    image?.close();
    image = loaded.image;
    model = view.model = next;
    currentId = id;
    summaries.set(id, loaded.garment);
    history.replaceState(null, "", `?id=${encodeURIComponent(id)}`);
    rebuild();
    view.fit();
    say(`${id} loaded`);
  } catch (error) {
    say(error instanceof Error ? error.message : String(error));
  }
  update();
}

async function save() {
  if (!model) return;
  model.finishOpen();
  const g = model.garment;
  const out: Garment = {
    ...g,
    erase: g.erase.filter((p) => p.length >= 3),
    layers: Object.fromEntries(Object.entries(g.layers).filter(([, p]) => (p?.length ?? 0) >= 3)),
  };
  const m = missing(out);
  out.status = m.anchors.length || m.layers.length ? "cutout" : "ready";
  saveBtn.disabled = true;
  try {
    const res = await fetch(`/__api/garments/${encodeURIComponent(currentId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(out),
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    Object.assign(g, { status: out.status, layers: out.layers, erase: out.erase });
    model.dirty = false;
    say(`Saved ${g.id} at ${clock()} · status ${out.status}`);
  } catch (error) {
    say(`Save failed: ${error instanceof Error ? error.message : error}`);
  }
  update(true);
}

async function init() {
  const wanted = new URLSearchParams(location.search).get("id");
  try {
    ids = (await (await fetch("/garments/index.json", { cache: "no-store" })).json()) as string[];
  } catch {
    say("No garment index yet (public/garments/index.json)");
  }
  if (wanted && !ids.includes(wanted)) ids.push(wanted);
  update();
  await Promise.all(
    ids.map(async (id) => {
      try {
        summaries.set(id, (await (await fetch(`/garments/${id}/garment.json`, { cache: "no-store" })).json()) as Garment);
      } catch {
        summaries.set(id, "garment.json not found");
      }
    }),
  );
  update();
  const first = wanted ?? ids.find((id) => {
    const g = summaries.get(id);
    return typeof g === "object" && g.image;
  });
  if (first) await select(first);
}

listEl.addEventListener("click", (e) => {
  const id = (e.target as HTMLElement).closest<HTMLElement>("[data-id]")?.dataset.id;
  if (id) void select(id);
});

toolEl.addEventListener("click", (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>("[data-anchor], [data-layer], [data-erase], [data-action]");
  if (!t || !model) return;
  const { anchor, layer, erase, action } = t.dataset;
  if (anchor) {
    model.pending = model.pending === anchor ? null : (anchor as AnchorName);
    model.selectedAnchor = model.pending;
  } else if (layer) {
    model.finishOpen();
    model.layer = layer as LayerName;
    model.selected = null;
  } else if (erase) {
    model.deleteErase(Number(erase));
  } else if (action === "clear-layer") {
    model.clearLayer();
  }
  update();
});

for (const b of document.querySelectorAll<HTMLButtonElement>("[data-mode]")) {
  b.addEventListener("click", () => setMode(b.dataset.mode as Mode));
}
$("fit").addEventListener("click", () => view.fit());
undoBtn.addEventListener("click", () => model?.undo());
saveBtn.addEventListener("click", () => void save());
armInput.addEventListener("input", () => update());

// Buttons and list rows must not take focus: Space pans and Enter closes polygons.
document.addEventListener("mousedown", (e) => {
  if ((e.target as HTMLElement).closest("button, li")) e.preventDefault();
});

window.addEventListener("keydown", (e) => {
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (mod && key === "s") {
    e.preventDefault();
    void save();
    return;
  }
  if (mod && key === "z") {
    e.preventDefault();
    if (!model?.undo()) say("Nothing to undo");
    return;
  }
  if (mod || e.altKey) return;
  if (e.key === " ") {
    e.preventDefault();
    view.setSpace(true);
  } else if (key === "f") {
    view.fit();
  } else if (key === "1" || key === "2" || key === "3") {
    setMode((["anchor", "layer", "erase"] as const)[Number(key) - 1]);
  } else if (!model) {
    return;
  } else if (e.key === "Enter") {
    say(model.closeOpen());
  } else if (e.key === "Escape") {
    model.pending = model.selectedAnchor = null;
    model.selected = null;
    model.finishOpen();
    update();
  } else if (e.key === "Backspace" || e.key === "Delete") {
    e.preventDefault();
    if (model.mode === "anchor") model.deleteAnchor();
    else model.deletePoint();
  }
});
window.addEventListener("keyup", (e) => {
  if (e.key === " ") view.setSpace(false);
});
window.addEventListener("blur", () => view.setSpace(false));
window.addEventListener("beforeunload", (e) => {
  if (model?.dirty) e.preventDefault();
});
for (const type of ["pointerdown", "pointermove", "keydown", "wheel"]) {
  window.addEventListener(type, () => (lastInput = performance.now()), { passive: true });
}

setInterval(() => {
  if (!model || document.hidden || performance.now() - lastInput > IDLE_MS) return;
  model.garment.editSeconds = (model.garment.editSeconds ?? 0) + 1;
  renderTimer();
}, 1000);

view.onMessage = say;
view.onCursor = (p) => {
  coordsEl.textContent = p ? `x ${Math.round(p[0])} · y ${Math.round(p[1])} · zoom ${Math.round(view.zoom * 100)}%` : "";
};

void init();
