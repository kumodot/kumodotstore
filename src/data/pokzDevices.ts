// The Pocket Operator models a buyer can pick under the 3D view ("YOUR POCKET OPERATOR"). Only the look of the
// device changes (the case stays the same): the accent color of the knob tops (GLB part device_color) and the
// screen picture (GLB part device_screen, a plane). Colors are approximate.
//
// id: goes in the order code as D=<id>. Never change or reuse one that shipped.
// screen: picture in public/models/pokz/screens/<id>.jpg (or .png / .webp), optional until the captures exist.
export interface PokzDevice {
  id: string;
  name: string;
  accent: string;
  special?: boolean;
}

export const POKZ_DEVICES: PokzDevice[] = [
  { id: "po12", name: "PO-12 Rhythm", accent: "#78B843" },
  { id: "po14", name: "PO-14 Sub", accent: "#268BCB" },
  { id: "po16", name: "PO-16 Factory", accent: "#F47B30" },
  { id: "po20", name: "PO-20 Arcade", accent: "#9354B8" },
  { id: "po24", name: "PO-24 Office", accent: "#F3C52B" },
  { id: "po28", name: "PO-28 Robot", accent: "#E84640" },
  { id: "po32", name: "PO-32 Tonic", accent: "#909090" },
  { id: "po33", name: "PO-33 K.O!", accent: "#D0D0D0" },
  { id: "po35", name: "PO-35 Speak", accent: "#32B6A4" },
  { id: "po128", name: "PO-128 Mega Man", accent: "#268AD9", special: true },
  { id: "po133", name: "PO-133 Street Fighter", accent: "#DF3434", special: true },
  { id: "po137", name: "PO-137 Rick & Morty", accent: "#A5CE39", special: true },
];

export const DEFAULT_DEVICE = "po33";
