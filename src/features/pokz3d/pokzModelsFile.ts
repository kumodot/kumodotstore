// Writes src/data/pokzModels.ts: the Pocket Operator SKUs made in the 3D Kustomizer's Studio panel.
import type { PokzSku } from "@/data/pokzModels.ts";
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
// hidden: GLB nodes (top level) that do not show on this SKU. Parts tagged for another model (_koii, _pokz02...) hide on their own.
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
}
`;

export function pokzModelsTs(list: PokzSku[]): string {
  const rows = list.map((k) => `  ${JSON.stringify(k)},`);
  return `${HEAD}\nexport const POKZ_SKUS: PokzSku[] = [${rows.length ? `\n${rows.join("\n")}\n` : ""}];\n`;
}

export const savePokzSkus = (list: PokzSku[]) => studioWrite("pokzModels.ts", pokzModelsTs(list));
