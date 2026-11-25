import type { AnchorName, LayerName } from "../garment";

const RIGHT = "on the image's RIGHT";
const LEFT = "on the image's LEFT";

export const LEFT_COLOR = "#22d3ee";
export const RIGHT_COLOR = "#fb923c";
export const CENTER_COLOR = "#facc15";
export const ERASE_COLOR = "#f87171";

export const ANCHORS: Record<AnchorName, { label: string; hint: string }> = {
  neckCenter: { label: "neckC", hint: "middle of the front neckline, at its lowest point" },
  neckLeft: { label: "neckL", hint: `wearer's left end of the neckline, where the shoulder seam starts — ${RIGHT}` },
  neckRight: { label: "neckR", hint: `wearer's right end of the neckline, where the shoulder seam starts — ${LEFT}` },
  shoulderLeft: { label: "shL", hint: `wearer's left shoulder seam, outer end where the sleeve starts — ${RIGHT}` },
  shoulderRight: { label: "shR", hint: `wearer's right shoulder seam, outer end where the sleeve starts — ${LEFT}` },
  armpitLeft: { label: "pitL", hint: `wearer's left armpit, where the sleeve's underside meets the side — ${RIGHT}` },
  armpitRight: { label: "pitR", hint: `wearer's right armpit, where the sleeve's underside meets the side — ${LEFT}` },
  elbowLeft: { label: "elbL", hint: `wearer's left sleeve at the elbow, middle of the sleeve width — ${RIGHT}` },
  elbowRight: { label: "elbR", hint: `wearer's right sleeve at the elbow, middle of the sleeve width — ${LEFT}` },
  sleeveEndLeft: { label: "endL", hint: `middle of the wearer's left sleeve opening (cuff) — ${RIGHT}` },
  sleeveEndRight: { label: "endR", hint: `middle of the wearer's right sleeve opening (cuff) — ${LEFT}` },
  hemLeft: { label: "hemL", hint: `wearer's left bottom corner of the hem — ${RIGHT}` },
  hemRight: { label: "hemR", hint: `wearer's right bottom corner of the hem — ${LEFT}` },
  hoodTop: { label: "hood", hint: "top of the hood, in the middle" },
};

export function anchorColor(name: AnchorName) {
  return name.endsWith("Left") ? LEFT_COLOR : name.endsWith("Right") ? RIGHT_COLOR : CENTER_COLOR;
}

const SLEEVE_TIP = "Only the seam edge (shoulder seam to armpit) needs care; the outer edge can run loosely outside the sleeve.";

export const LAYERS: Record<LayerName, { color: string; hint: string }> = {
  sleeveLeft: { color: LEFT_COLOR, hint: `Wearer's left sleeve, ${RIGHT}. ${SLEEVE_TIP}` },
  sleeveRight: { color: RIGHT_COLOR, hint: `Wearer's right sleeve, ${LEFT}. ${SLEEVE_TIP}` },
  hood: { color: "#a78bfa", hint: "The hood (hoodies). It is drawn behind the head and the torso." },
  collar: { color: "#a3e635", hint: "Optional: a collar or lapel drawn in front of the torso." },
};

export const ERASE_HINT = "Outline what is not garment (hanger hooks, hands, mannequin necks); it becomes transparent.";
