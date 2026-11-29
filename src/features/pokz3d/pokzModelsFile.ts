// Writes src/data/pokzModels.ts: the Pocket Operator SKUs made in the 3D Kustomizer's Studio panel.
import type { PokzSku } from "@/data/pokzModels.ts";
import type { PrintLook } from "@/data/pokzLook.ts";
import { studioWrite } from "@/features/admin/studioApi.ts";

const HEAD = `// Pocket Operator SKUs, made in the Store Studio (3D Kustomizer, Studio panel). Each one is a button on top of the
// Pocket Operator Kustomizer: a case model with its colors, which parts the buyer may change and which parts show.
//
// sku: the id of a store product (src/data/products.ts, Products tab), goes in the order code as T=<id>.
// code: the full PK1 order code with every color of this SKU (see src/features/pokz3d/pokzCode.ts).
// locks: what the buyer can NOT change: "pads", "fn" (function buttons) or a part name (FACEPLATE, back, bezel, ...).
// viewOnly: nothing can be changed, the buyer can only look at it.
// links: part -> the part whose color it always copies (POKZ-01: { bezel: "FACEPLATE" }). Clicking a linked part edits its leader.
// shieldIncluded: the shield comes with this product ("Check with the Shield" says SHIELD INCLUDED, else SHIELD OPTIONAL).
//   The shield is an Etsy option: it never goes in the order code.
// knobsIncluded: the knobs come with this product (picking a knob says KNOBS INCLUDED, else KNOBS OPTIONAL: an add-on,
//   like the shield). Their colors still go in the order code (K=), so they print right when the buyer adds them.
// hidden: GLB nodes (top level) that do not show on this SKU. Parts tagged for another model (_koii, _pokz02...) hide on their own.
// shieldProduct / knobsProduct: the store product (src/data/products.ts) that sells the add-on. When the shield or the
//   knobs are optional on this SKU, the SHIELD OPTIONAL / KNOBS OPTIONAL note links to that product's Etsy listing.
// borrowed: parts of other models (badge_jp_koii...) this SKU shows anyway (a theme that mixes parts). Set in the Studio,
//   "From other models". They show, take colors and go in this SKU's code like the model's own parts.
export interface PokzSku {
  sku: string;
  name: string;
  enabled: boolean;
  viewOnly: boolean;
  code: string;
  locks: string[];
  hidden: string[];
  links?: Record<string, string>;
  shieldIncluded?: boolean;
  knobsIncluded?: boolean;
  borrowed?: string[];
  shieldProduct?: string;
  knobsProduct?: string;
}
`;

export function pokzModelsTs(list: PokzSku[]): string {
  const rows = list.map((k) => `  ${JSON.stringify(k)},`);
  return `${HEAD}\nexport const POKZ_SKUS: PokzSku[] = [${rows.length ? `\n${rows.join("\n")}\n` : ""}];\n`;
}

export const savePokzSkus = (list: PokzSku[]) => studioWrite("pokzModels.ts", pokzModelsTs(list));

const LOOK_HEAD = `// Print-lines look of the Pocket Operator 3D Kustomizer, set in the Store Studio (3D Kustomizer, Studio panel, PRINT LOOK).
// Applies to every case part of every POKZ model (not the Pocket Operator itself, not the shield or the LEDs).
//
// lines: strength of the print-lines bump (0 = off).
// caseLineMm: distance between lines on the case (diagonal, like the shield).
// buttonLineMm: distance between lines on the pads, function keys and play (horizontal).
// knobLines / knobLineMm: rings around the knobs and the lever (a cylinder projection).
// roughness / specular: the shine of the case parts.
export interface PrintLook {
  lines: number;
  caseLineMm: number;
  buttonLineMm: number;
  knobLines: boolean;
  knobLineMm: number;
  roughness: number;
  specular: number;
}

`;

/** Writes src/data/pokzLook.ts (PRINT LOOK in the Studio panel). */
export const savePrintLook = (look: PrintLook) =>
  studioWrite("pokzLook.ts", `${LOOK_HEAD}export const POKZ_PRINT_LOOK: PrintLook = ${JSON.stringify(look)};\n`);
