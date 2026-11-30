// Pocket Operator SKUs, made in the Store Studio (3D Kustomizer, Studio panel). Each one is a button on top of the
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

export const POKZ_SKUS: PokzSku[] = [
  {"sku":"pokz-01","name":"POKZ_01 Case","enabled":true,"viewOnly":false,"code":"RD_RD_RD_RD/OR_OR_OR_OR/YE_YE_YE_YE/WH_WH_WH_WH|PK1|M=P1|T=pokz-01|D=-|B=DG_OR_DG_OR_DG_OR|P=RD|L=-|C=PU_DG_-_PU|K=RD_DG|E=logo_bat.OR|JC","locks":["back","pads_led","fn","btn_play"],"hidden":[],"links":{"bezel":"FACEPLATE"},"shieldProduct":"pokz_shield","knobsProduct":"pokz_knobs_lever"},
  {"sku":"pokz-02","name":"POKZ_02 Case","enabled":true,"viewOnly":false,"code":"RD_RD_RD_RD/OR_OR_OR_OR/YE_YE_YE_YE/WH_WH_WH_WH|PK1|M=P2|T=pokz-02|D=-|B=DG_OR_DG_OR_DG_OR|P=RD|L=-|C=MG_DG_-_DG|K=RD_DG|E=mask_mic_pokz02_koii.DG,logo_bat.OR,badge_jp_pokz02.OR|DI","locks":["bezel","knob2","knob1","back","pads_led","fn","btn_play","FACEPLATE"],"hidden":["mask_pads_koii"],"knobsIncluded":true,"shieldProduct":"pokz_shield"},
  {"sku":"pokz-koii","name":"POKZ-KOII","enabled":true,"viewOnly":true,"code":"LG_BK_BK_BK/LG_BK_BK_BK/LG_BK_BK_BK/LG_BK_BK_BK|PK1|M=K2|T=pokz-koii|D=-|B=LG_OR_DG_OR_-_OR|P=LG|L=-|C=LG_DG_-_DG|K=OR_DG|E=badge_jp_koii.OR,mask_mic_pokz02_koii.DG,mask_pads_koii.MG,logo_bat.OR|GS","locks":[],"hidden":[],"shieldIncluded":true,"knobsIncluded":true},
];
