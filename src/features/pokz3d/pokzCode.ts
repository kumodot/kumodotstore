// POKZ order code, v2 ("PK1" block).
//
// The legacy 16-pad code stays first and untouched, so every code already in
// orders, themes and the Local Store Manager keeps working. Everything new
// lives in its own block after the first "|". Old parsers cut at the first "|"
// and still read the pads.
//
//   RD_RD_RD_RD/OR_OR_OR_OR/YE_YE_YE_YE/WH_WH_WH_WH|PK1|M=P2|B=-|P=-|L=-|C=-|K=-|3F
//   \___________________ legacy pads ____________/  \_____________ PK1 block ____/ check
//
// Fields (order is fixed, "-" means "default for that part"):
//   M  model         P1 = POKZ-01, P2 = POKZ-02, K2 = KOII (the case geometry)
//   T  SKU           the product the buyer picked on top (a model theme made in the Studio), "-" = none
//   D  the buyer's Pocket Operator (po33, po12...), shows on the 3D device only, the case is the same
//   B  fn buttons    smp_patt_bpm_star_fx_rec   (6 colors, or a single "-")
//   P  play button   1 color
//   L  pad LEDs      1 color. Only in a SKU's saved code: the LEDs never change, so orders leave L out (it decodes to
//                    the SKU's / default color). Old orders that have L still read fine.
//   C  case          faceplate_back_shield_bezel (4 colors, "-" allowed per slot)
//   K  knob colors   knob1_knob2. Cases always ship with 2 knobs (the lever is only sold in the separate knob kit).
//                    K=0: no knobs ordered (on a SKU where the knobs are an add-on, bought as a separate listing).
//   N  (old, ignored) knob setup from an early prototype
//   E  extra parts   model details (badges, masks...): name.COLOR pairs joined by ",". Only in the SKU's own saved code:
//                    an order names its SKU in T, and the SKU already knows these colors, so orders leave E out.
//   X  extras        reserved for locked parts (badge, tabs, battery cover). Not written yet.
// The last field is a checksum of everything before it: a = 7, then a = (a*31 + charCode) % 1296 per character,
// base 36, 2 chars. Same formula as the FM1 code but a different start (FM1 starts at 0), so the two never mix.

export const PK_VERSION = "PK1";

export const FN_BUTTONS = ["smp", "patt", "bpm", "star", "fx", "rec"] as const;
export type FnButton = (typeof FN_BUTTONS)[number];

export const MODEL_CODES = { P1: "pokz-01", P2: "pokz-02", K2: "koii" } as const;
export type ModelCode = keyof typeof MODEL_CODES;

/** Model-only parts carry their models at the end of the name (badge_jp_koii, mask_mic_pokz02_koii); a part with no
 *  tag is on every model. Extra-part colors only count for the parts that exist on the build's model. */
export const MODEL_TAG = { P1: "pokz01", P2: "pokz02", K2: "koii" } as const;
const PART_TAGS = Object.values(MODEL_TAG);
export const partOnModel = (name: string, model: ModelCode) => {
  const tags = PART_TAGS.filter((t) => new RegExp(`_${t}(?=_|$)`, "i").test(name));
  return !tags.length || (tags as string[]).includes(MODEL_TAG[model]);
};

export type KnobConfig = "LK" | "KK";

export interface PokzBuild {
  model: ModelCode;
  sku: string;                             // the model theme (product) it started from, "" = none
  device: string;                          // the buyer's PO model (src/data/pokzDevices.ts), "" = not picked
  pads: string[];                          // 16, row-major, top-left first (same order as the legacy code)
  fn: Record<FnButton, string>;
  play: string;
  led: string;
  faceplate: string;
  back: string;
  shield: string;                          // translucent colors only
  bezel: string;                           // the frame around the device screen
  knob1: string;                           // slot 1: the lever (LK) or a knob (KK)
  knob2: string;                           // slot 2: always a knob
  handle: string;                          // the lever handle
  lever: string;                           // the lever body (knobs & lever kit only; cases ship with 2 knobs)
  kitKnob1: string;                        // the knobs & lever kit's own 2 knobs: a separate product, so their colors are
  kitKnob2: string;                        //   kept apart from the case's knobs (knob1 / knob2)
  extra: Record<string, string>;           // GLB parts outside the fixed list (badge_jp_koii, mask_pads_pokz02...): their color
  knobs: KnobConfig;
  knobsOff?: boolean;                      // no knobs ordered (K=0): knobs are an add-on on this SKU and the buyer left them out
}

// Placeholder defaults until Marcelo sets the real ones.
export const DEFAULTS = {
  fn: "BK",
  play: "BK",
  led: "TW",
  faceplate: "BK",
  back: "BK",
  shield: "TW",
  bezel: "BK",
  knob: "WH",
  handle: "WH",
  lever: "WH",
} as const;

export const defaultBuild = (pads: string[]): PokzBuild => ({
  model: "P2",
  sku: "",
  device: "",
  pads: pads.slice(0, 16),
  fn: Object.fromEntries(FN_BUTTONS.map((b) => [b, DEFAULTS.fn])) as Record<FnButton, string>,
  play: DEFAULTS.play,
  led: DEFAULTS.led,
  faceplate: DEFAULTS.faceplate,
  back: DEFAULTS.back,
  shield: DEFAULTS.shield,
  bezel: DEFAULTS.bezel,
  knob1: DEFAULTS.knob,
  knob2: DEFAULTS.knob,
  handle: DEFAULTS.handle,
  lever: DEFAULTS.lever,
  kitKnob1: DEFAULTS.knob,
  kitKnob2: DEFAULTS.knob,
  extra: {},
  knobs: "KK",
});

const checksum = (str: string) => {
  let a = 7;
  for (let i = 0; i < str.length; i++) a = (a * 31 + str.charCodeAt(i)) % 1296;
  return a.toString(36).toUpperCase().padStart(2, "0");
};

const d = (v: string, def: string) => (v === def ? "-" : v);
const u = (v: string | undefined, def: string) => (!v || v === "-" ? def : v);

export function legacyCode(pads: string[]): string {
  const rows: string[] = [];
  for (let i = 0; i < 16; i += 4) rows.push(pads.slice(i, i + 4).join("_"));
  return rows.join("/");
}

function knobField(b: PokzBuild): string {
  if (b.knobsOff) return "0";
  const v = [d(b.knob1, DEFAULTS.knob), d(b.knob2, DEFAULTS.knob)];
  return v.every((x) => x === "-") ? "-" : v.join("_");
}

/** What a SKU fixes for the buyer: its saved code, its locks and view-only flag (a slice of PokzSku). */
export interface SkuRules { code: string; locks: string[]; viewOnly: boolean }
const SINGLE_LOCKS: [string, "play" | "led" | "faceplate" | "back" | "bezel" | "knob1" | "knob2"][] = [
  ["btn_play", "play"], ["pads_led", "led"], ["FACEPLATE", "faceplate"], ["back", "back"], ["bezel", "bezel"], ["knob1", "knob1"], ["knob2", "knob2"],
];
const lockedBy = (rules: SkuRules) => (k: string) => rules.viewOnly || rules.locks.includes(k);

/** Locked parts come from the SKU, never from the code: orders leave them out ("-"), and whatever an old or hand-made
 *  code says for them is ignored. Pads always stay in the code (the legacy block needs all 16), but locked pads still
 *  come from the SKU. */
export function withSkuLocks(b: PokzBuild, rules: SkuRules): PokzBuild {
  const r = parsePokzCode(rules.code);
  if (!r.ok) return b;
  const s = r.build, on = lockedBy(rules);
  const n: PokzBuild = { ...b, fn: { ...b.fn }, pads: [...b.pads] };
  if (on("pads")) n.pads = [...s.pads];
  if (on("fn")) for (const k of FN_BUTTONS) n.fn[k] = s.fn[k];
  for (const [lock, f] of SINGLE_LOCKS) if (on(lock)) n[f] = s[f];
  return n;
}

/** The order code. `withExtras` adds the E field: only for the code a SKU is saved with (src/data/pokzModels.ts).
 *  `borrowed`: parts of other models that this SKU shows anyway (PokzSku.borrowed), kept in E like the model's own.
 *  `locks`: for an order of a SKU, its locked parts are written as "-" (the SKU decides them, see withSkuLocks). */
export function formatPokzCode(b: PokzBuild, withExtras = false, borrowed: string[] = [], locks?: Omit<SkuRules, "code">): string {
  if (withExtras) b = { ...b, knobsOff: false };   // a SKU's own code always has its knob colors
  if (locks && !withExtras) {
    const on = lockedBy({ code: "", ...locks });
    b = { ...b, fn: { ...b.fn } };
    if (on("fn")) for (const k of FN_BUTTONS) b.fn[k] = DEFAULTS.fn;
    for (const [lock, f] of SINGLE_LOCKS) if (on(lock)) b[f] = f === "knob1" || f === "knob2" ? DEFAULTS.knob : DEFAULTS[f];
  }
  const fnVals = FN_BUTTONS.map((k) => b.fn[k]);
  const fn = fnVals.every((v) => v === DEFAULTS.fn) ? "-" : fnVals.map((v) => d(v, DEFAULTS.fn)).join("_");
  // the shield is an Etsy option, not part of the order code: its slot is always "-" in orders (the SKU keeps its preview color)
  const caseVals = [d(b.faceplate, DEFAULTS.faceplate), d(b.back, DEFAULTS.back), withExtras ? d(b.shield, DEFAULTS.shield) : "-", d(b.bezel, DEFAULTS.bezel)];
  const cs = caseVals.every((v) => v === "-") ? "-" : caseVals.join("_");
  const extra = Object.entries(b.extra).filter(([n]) => partOnModel(n, b.model) || borrowed.includes(n));   // other models' parts only when borrowed
  const body = [
    legacyCode(b.pads),
    PK_VERSION,
    `M=${b.model}`,
    `T=${b.sku || "-"}`,
    `D=${b.device || "-"}`,
    `B=${fn}`,
    `P=${d(b.play, DEFAULTS.play)}`,
    ...(withExtras ? [`L=${d(b.led, DEFAULTS.led)}`] : []),
    `C=${cs}`,
    `K=${knobField(b)}`,
    ...(withExtras && extra.length ? [`E=${extra.map(([n, c]) => `${n}.${c}`).join(",")}`] : []),
  ].join("|");
  return `${body}|${checksum(body)}`;
}

// Knobs & lever kit (the separate listing, ?mode=knobs): its own code, it can never load as a case.
//   PKK1|K=<knob1>_<knob2>|V=<lever body>|H=<lever handle>|<check>     (same checksum as PK1, start 7)
export const KIT_VERSION = "PKK1";
// copied from the order box: line breaks, and a "/" at the end of a line or before a "|" (same clean-up as parsePokzCode)
const cleanKit = (raw: string) => raw.replace(/\s/g, "").replace(/\/+(?=\|)/g, "").replace(/\/+$/, "");
export const isKnobKit = (raw: string) => cleanKit(raw).startsWith(`${KIT_VERSION}|`);
/** The kit's code from a build: its own knobs (kitKnob1/2), never the case's. */
export const kitOf = (b: PokzBuild) => ({ knob1: b.kitKnob1, knob2: b.kitKnob2, lever: b.lever, handle: b.handle });
/** Finds a knobs & lever code inside any pasted text (an order can hold a case code and a kit code). "" when none. */
export function findKnobKit(raw: string): string {
  const m = cleanKit(raw).match(/PKK1\|K=[^|]*\|V=[^|]*\|H=[^|]*\|[0-9A-Z]{2}/);
  return m ? m[0] : "";
}
export function formatKnobKit(b: Pick<PokzBuild, "knob1" | "knob2" | "lever" | "handle">): string {
  const body = [KIT_VERSION, `K=${b.knob1}_${b.knob2}`, `V=${b.lever}`, `H=${b.handle}`].join("|");
  return `${body}|${checksum(body)}`;
}
export type KitResult = { ok: true; knob1: string; knob2: string; lever: string; handle: string } | { ok: false; error: string };
export function parseKnobKit(raw: string): KitResult {
  const parts = cleanKit(raw).split("|");
  if (parts[0] !== KIT_VERSION) return { ok: false, error: "Not a knobs & lever code (it should start with PKK1)." };
  const ck = parts[parts.length - 1];
  if (checksum(parts.slice(0, -1).join("|")) !== ck) return { ok: false, error: "The code was changed by hand (checksum does not match)." };
  const get = (k: string) => parts.find((p) => p.startsWith(`${k}=`))?.slice(2) ?? "";
  const [knob1 = DEFAULTS.knob, knob2 = DEFAULTS.knob] = get("K").split("_");
  return { ok: true, knob1, knob2, lever: get("V") || DEFAULTS.lever, handle: get("H") || DEFAULTS.handle };
}

export type ParseResult =
  | { ok: true; build: PokzBuild; legacy: boolean }
  | { ok: false; error: string };

/** Reads a legacy 16-pad code (the new parts get their defaults) or a full PK1 code. */
export function parsePokzCode(raw: string): ParseResult {
  // copied from the order box: no spaces, and no "/" before the block or at the end (rows are copied as "AA_BB_CC_DD/")
  const code = raw.replace(/\s/g, "").replace(/\/+(?=\|)/g, "").replace(/\/+$/, "");
  const parts = code.split("|");
  const pads = parts[0].split(/[/_]/).filter(Boolean);
  if (pads.length < 16) return { ok: false, error: "The code needs 16 pad colors." };
  const build = defaultBuild(pads);
  if (parts.length === 1) return { ok: true, build, legacy: true };

  if (parts[1] !== PK_VERSION) return { ok: false, error: `Unknown code block "${parts[1]}".` };
  const ck = parts[parts.length - 1];
  if (checksum(parts.slice(0, -1).join("|")) !== ck) return { ok: false, error: "The code was changed by hand (checksum does not match)." };

  for (const f of parts.slice(2, -1)) {
    const [k, v = ""] = f.split("=");
    if (k === "M") {
      if (!(v in MODEL_CODES)) return { ok: false, error: `Unknown model "${v}".` };
      build.model = v as ModelCode;
    } else if (k === "D") {
      build.device = v === "-" ? "" : v;
    } else if (k === "T") {
      build.sku = v === "-" ? "" : v;
    } else if (k === "B") {
      const vals = v.split("_");
      if (vals.length === 1) FN_BUTTONS.forEach((b) => (build.fn[b] = u(vals[0], DEFAULTS.fn)));
      else if (vals.length === FN_BUTTONS.length) FN_BUTTONS.forEach((b, i) => (build.fn[b] = u(vals[i], DEFAULTS.fn)));
      else return { ok: false, error: "Function buttons need 6 colors." };
    } else if (k === "P") build.play = u(v, DEFAULTS.play);
    else if (k === "L") build.led = u(v, DEFAULTS.led);
    else if (k === "C") {
      const [fp, bk, sh, bz] = v === "-" ? [] : v.split("_");
      build.faceplate = u(fp, DEFAULTS.faceplate);
      build.back = u(bk, DEFAULTS.back);
      build.shield = u(sh, DEFAULTS.shield);
      build.bezel = u(bz, DEFAULTS.bezel);
    } else if (k === "E") {
      build.extra = {};
      if (v !== "-") for (const pair of v.split(",")) {
        const dot = pair.lastIndexOf(".");
        if (dot > 0) build.extra[pair.slice(0, dot)] = pair.slice(dot + 1);
      }
    } else if (k === "K") {
      build.knobsOff = v === "0";
      const [a, c] = v === "-" || v === "0" ? [] : v.split("_");
      build.knob1 = u(a, DEFAULTS.knob);
      build.knob2 = u(c, DEFAULTS.knob);
    }
    // unknown keys (future X=) are ignored so older builds of this page still read newer codes
  }
  return { ok: true, build, legacy: false };
}
