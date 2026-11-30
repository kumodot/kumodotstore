// POKZ Kustomizer 3D: the Pocket Operator card of the Kustomizer page (replaced the 2D pad grid).
// Same editing flow as the FM1 Kustomizer: click a part, brackets on it, the color ring opens, pick.
// The Studio panel (SKUs: colors, locks, parts that show) only exists on the local dev server. Version: PROTO_VERSION below.
// Same editing flow as the FM1 Kustomizer: click a part, brackets on it, the color ring opens, pick.
// The live 2D page is not touched.
import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { playGlitch } from "@/utils/glitchSound.ts";
import { TEMPLATES } from "@/data/templates.ts";
import { colorsStore } from "@/data/colorsStore.ts";
import { offeredColors } from "@/data/colorAvailability.ts";
import { ThemeFilmstrip } from "@/components/ui/ThemeFilmstrip.tsx";
import { GlitchTitle } from "@/components/ui/GlitchTitle.tsx";
import { CodeOutput } from "@/features/kustomizer/components/CodeOutput.tsx";
import { SwipePicker } from "@/components/ui/SwipePicker.tsx";
import { PokzThumb } from "@/features/kustomizer/components/PokzThumb.tsx";
import type { PokzLook } from "@/features/kustomizer/components/PokzSilhouette.tsx";
import { RadialColorMenu } from "@/features/fm1/RadialColorMenu.tsx";
import { getSwatchStyle } from "@/features/kustomizer/utils/colorSystem.ts";
import { POKZ_SKUS, type PokzSku } from "@/data/pokzModels.ts";
import { savePokzSkus, savePrintLook } from "./pokzModelsFile.ts";
import { POKZ_PRINT_LOOK, type PrintLook } from "@/data/pokzLook.ts";
import { setFlash, takeFlash } from "@/features/admin/studioFlash.ts";
import { PRODUCTS } from "@/data/products.ts";
import { POKZ_DEVICES, DEFAULT_DEVICE } from "@/data/pokzDevices.ts";
import { isFm1Code } from "@/features/fm1/fm1Code.ts";
import { PokzScene, PAD_PARTS, TAB_PARTS, type ModelTag } from "./pokzScene.ts";
import {
  FN_BUTTONS, defaultBuild, formatPokzCode, formatKnobKit, kitOf, findKnobKit, parseKnobKit, isKnobKit, withSkuLocks, legacyCode, parsePokzCode,
  type FnButton, type KnobConfig, type ModelCode, type PokzBuild,
} from "./pokzCode.ts";

const PROTO_VERSION = "1.19.4";
// Studio PRINT LOOK sliders: [key, label, min, max, step]
const LOOK_SLIDERS: [Exclude<keyof PrintLook, "knobLines">, string, number, number, number][] = [
  ["lines", "Lines strength", 0, 0.4, 0.01],
  ["caseLineMm", "Case line mm", 0.1, 1.5, 0.05],
  ["buttonLineMm", "Button line mm", 0.05, 1, 0.05],
  ["knobLineMm", "Knob ring mm", 0.05, 1, 0.05],
  ["roughness", "Roughness", 0.1, 1, 0.01],
  ["specular", "Specular", 0, 1, 0.005],
];
const GLB = `${import.meta.env.BASE_URL}models/pokz/POKZ_site_v0.8.glb`;

// Locked for now: the tabs follow the faceplate and a click on them edits the faceplate.
// A future model (or a secret theme) opens them, like the SIDE color on the FM1.
const TABS_OPEN = false;
/** What a click on a part edits. Pads only mode: just the pads, the rest is a ghost. Locked parts (SKU rules) are not picked.
 *  The shield is never picked on the case: it only drops in for a look ("Check with the Shield"). */
const KIT_PARTS = ["knob1", "knob2", "lever", "lever_handle"];
const targetFor = (only: "pads" | "knobs" | null, blocked: (t: string) => boolean, links: Record<string, string> = {}) => (part: string): string | null => {
  let t = part === "shield_cover" || part === "logo_shield" ? null
    : only === "pads" ? (part.startsWith("pad_") ? part : null)
    : only === "knobs" ? (KIT_PARTS.includes(part) ? part : null)
    : !TABS_OPEN && TAB_PARTS.includes(part) ? "FACEPLATE" : part;
  if (t) t = leaderOf(t, links);   // a linked part hands the click to the part it follows
  return t && blocked(t) ? null : t;
};

/** The part whose color this one follows (SKU "linked colors"), following chains, or itself. */
function leaderOf(part: string, links: Record<string, string>): string {
  let p = part;
  for (let i = 0; i < 8 && links[p] && links[p] !== part; i++) p = links[p];
  return p;
}
/** The build with every linked part painted like its leader (what the scene shows and what the order says). */
function withLinks(b: PokzBuild, links: Record<string, string>): PokzBuild {
  let n = b;
  for (const f of Object.keys(links)) n = withColor(n, f, colorOfPart(n, leaderOf(f, links)));
  return n;
}
// Parts a SKU can link to another part's color (the pads and the function buttons have their own "affect")
const LINKABLE = ["FACEPLATE", "back", "bezel", "btn_play", "pads_led", "knob1", "knob2"];

// What a SKU can lock: the 16 pads as one, the 6 function buttons as one, then each part.
const LOCKS: [string, string][] = [
  ["pads", "Pads"], ["fn", "Function buttons"], ["btn_play", "Play button"], ["pads_led", "LEDs"],
  ["FACEPLATE", "Faceplate (+ tabs)"], ["back", "Back"], ["bezel", "Bezel"], ["knob1", "Knob 1"], ["knob2", "Knob 2"],
  ["shield_cover", "Shield color"],
];
const lockKey = (t: string) => (t.startsWith("pad_") ? "pads" : t.startsWith("btn_") && t !== "btn_play" ? "fn" : t);
const LAST_SKU = "pokz3d_last_sku";
const MY_PO = "kumodot_pokz_my_po";
// UX rule: controls never move under the finger. The model name has a fixed width (the longest name), so the tab and
// its arrows keep their place while you step through the models.
const PO_NAME_CH = Math.max(...POKZ_DEVICES.map((d) => d.name.length));   // the buyer's Pocket Operator, remembered in this browser
const screenUrls = (id: string) => ["jpg", "png", "webp"].map((x) => `${import.meta.env.BASE_URL}models/pokz/screens/${id}.${x}`);
// a click on a name in the Studio "parts that show" list edits this target
const LIST_TARGET: Record<string, string> = { KNOB: "knob2", tab_top: "FACEPLATE", tab_bottom: "FACEPLATE" };

type Affect = "single" | "column" | "row" | "all";
const myPoId = () => { try { return localStorage.getItem("kumodot_pokz_my_po") ?? DEFAULT_DEVICE; } catch { return DEFAULT_DEVICE; } };

// The case models in one GLB: parts tagged for a model in their node name only show on that model.
const MODELS: { code: ModelCode; tag: ModelTag; name: string }[] = [
  { code: "P1", tag: "pokz01", name: "POKZ-01" },
  { code: "P2", tag: "pokz02", name: "POKZ-02" },
  { code: "K2", tag: "koii", name: "KOII" },
];
const tagOf = (code: ModelCode) => MODELS.find((m) => m.code === code)!.tag;
/** A node belongs on this model: no model tag, or tagged for it (the Studio list only shows those). */
const onModel = (name: string, tag: ModelTag) => {
  const tags = MODELS.map((m) => m.tag).filter((t) => new RegExp(`_${t}(?=_|$)`, "i").test(name));
  return !tags.length || tags.includes(tag);
};
/** The pads one pick paints, from the clicked pad (row-major 4x4, pad_01 top-left). */
function padsFor(pad: string, affect: Affect): string[] {
  const i = Number(pad.slice(4)) - 1, r = Math.floor(i / 4), c = i % 4;
  if (affect === "row") return PAD_PARTS.filter((_, k) => Math.floor(k / 4) === r);
  if (affect === "column") return PAD_PARTS.filter((_, k) => k % 4 === c);
  if (affect === "all") return [...PAD_PARTS];
  return [pad];
}

const LABEL: Record<string, string> = {
  btn_smp: "SOUND BUTTON", btn_patt: "PATTERN BUTTON", btn_bpm: "BPM BUTTON",
  btn_star: "STAR BUTTON", btn_fx: "FX BUTTON", btn_rec: "RECORD BUTTON",
  btn_play: "PLAY BUTTON", pads_led: "LEDS", FACEPLATE: "FACEPLATE", back: "BACK", bezel: "BEZEL", shield_cover: "SHIELD",
  tab_top: "TOP TAB", tab_bottom: "BOTTOM TAB",
  knob1: "KNOB 1", knob2: "KNOB 2", lever: "LEVER", lever_handle: "LEVER HANDLE",
};
// (the setup no longer renames anything: the lever has its own color now; the second argument is kept for the callers)
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const partLabel = (p: string, _knobs: KnobConfig = "LK") =>
  LABEL[p] ?? (p.startsWith("pad_") ? `PAD ${Number(p.slice(4))}` : p.replace(/_/g, " ").toUpperCase());
const isFn = (p: string) => p.startsWith("btn_") && p !== "btn_play";

/** The color of an edit target in a build. */
function colorOfPart(b: PokzBuild, part: string): string {
  if (part.startsWith("pad_")) return b.pads[Number(part.slice(4)) - 1];
  if (isFn(part)) return b.fn[part.slice(4) as FnButton];
  if (part === "btn_play") return b.play;
  if (part === "pads_led") return b.led;
  if (part === "FACEPLATE" || TAB_PARTS.includes(part)) return b.faceplate;
  if (part === "back") return b.back;
  if (part === "bezel") return b.bezel;
  if (part === "knob1") return b.knob1;
  if (part === "knob2") return b.knob2;
  if (part === "lever_handle") return b.handle;
  if (part === "lever") return b.lever;
  if (part === "kitKnob1") return b.kitKnob1;
  if (part === "kitKnob2") return b.kitKnob2;
  if (part === "shield_cover") return b.shield;
  return b.extra[part] ?? "";
}

function withColor(b: PokzBuild, part: string, id: string): PokzBuild {
  const n: PokzBuild = { ...b, pads: [...b.pads], fn: { ...b.fn } };
  if (part.startsWith("pad_")) n.pads[Number(part.slice(4)) - 1] = id;
  else if (isFn(part)) n.fn[part.slice(4) as FnButton] = id;
  else if (part === "btn_play") n.play = id;
  else if (part === "pads_led") n.led = id;
  else if (part === "FACEPLATE") n.faceplate = id;
  else if (part === "back") n.back = id;
  else if (part === "bezel") n.bezel = id;
  else if (part === "knob1") n.knob1 = id;
  else if (part === "knob2") n.knob2 = id;
  else if (part === "lever_handle") n.handle = id;
  else if (part === "lever") n.lever = id;
  else if (part === "kitKnob1") n.kitKnob1 = id;
  else if (part === "kitKnob2") n.kitKnob2 = id;
  else if (part === "shield_cover") n.shield = id;
  else n.extra = { ...n.extra, [part]: id };   // badges, masks and other model details
  return n;
}

/** The kit's knobs are their own colors: in Knobs & lever, a click on a knob edits kitKnob1/2, not the case's knobs. */
const kitPart = (t: string, kit: boolean) => (kit && t === "knob1" ? "kitKnob1" : kit && t === "knob2" ? "kitKnob2" : t);
/** A new case build keeps the kit's colors (the kit is another product, a case or SKU change never touches it). */
const keepKit = (from: PokzBuild, to: PokzBuild): PokzBuild => ({ ...to, kitKnob1: from.kitKnob1, kitKnob2: from.kitKnob2, lever: from.lever, handle: from.handle });

/** Every part's color for the scene (tabs follow the faceplate while they are locked). */
function sceneColors(b: PokzBuild): Record<string, string> {
  const c: Record<string, string> = {};
  PAD_PARTS.forEach((p, i) => (c[p] = b.pads[i]));
  FN_BUTTONS.forEach((k) => (c[`btn_${k}`] = b.fn[k]));
  Object.assign(c, { btn_play: b.play, pads_led: b.led, FACEPLATE: b.faceplate, back: b.back, bezel: b.bezel, shield_cover: b.shield,
    knob1: b.knob1, knob2: b.knob2, lever: b.lever, lever_handle: b.handle });
  TAB_PARTS.forEach((t) => (c[t] = b.faceplate));
  Object.assign(c, b.extra);
  return c;
}


/** An Etsy link without the tracking bits (?transaction_id=... from a copied order). "" when it is not a web link. */
const cleanUrl = (u: string) => {
  const t = u.trim();
  if (!/^https?:\/\//i.test(t)) return "";
  try { const x = new URL(t); return `${x.origin}${x.pathname}`; } catch { return ""; }
};

/** SHIELD / KNOBS INCLUDED or OPTIONAL over the 3D. Optional with a listing: the note is a link to it. */
function AddOnNote({ what, included, url }: { what: string; included: boolean; url: string }) {
  const cls = `ks text-lg sm:text-2xl px-3 py-1 bg-black/60 ${included ? "text-accent" : "text-white"}`;
  const link = !included && cleanUrl(url);
  return link
    ? <a href={link} target="_blank" rel="noopener noreferrer" className={`${cls} pointer-events-auto underline decoration-accent underline-offset-4 hover:text-accent`}>{what} OPTIONAL ↗</a>
    : <span className={cls}>{what} {included ? "INCLUDED" : "OPTIONAL"}</span>;
}

/** A bag button glued to an add-on's button: buys the add-on on its Etsy listing (new tab). Nothing without a listing. */
function BuyBag({ url, what }: { url: string; what: string }) {
  const link = cleanUrl(url);
  if (!link) return null;
  return (
    <a href={link} target="_blank" rel="noopener noreferrer" title={`Buy the ${what} on Etsy`} aria-label={`Buy the ${what} on Etsy`}
      className="flex items-center justify-center w-9 min-h-8 border border-l-0 border-border hover:border-accent hover:bg-accent/10">
      <img src="/add-to-bag_blue.png" alt="" className="w-4 h-4 object-contain" />
    </a>
  );
}

export function PokzKustomizer3D({ embedded = false, initialCode = null, startSku = null, startPadsOnly = false, startKnobsOnly = false, onAddToCart, editMode = false }: {
  embedded?: boolean;                        // inside the Kustomizer page (it draws the title and the product cards)
  initialCode?: string | null;               // ?code= from the cart's "edit" link, or an old 2D code
  startSku?: string | null;                  // ?sku= (or the store product): open on that case, the other cases tucked away
  startPadsOnly?: boolean;                   // ?mode=pads: open on "Pads only" (the 16 pads sold on their own)
  startKnobsOnly?: boolean;                  // ?mode=knobs: open on "Knobs & lever" (the knob kit sold on its own)
  onAddToCart?: (code: string) => void;      // only when the page was opened for a store product
  editMode?: boolean;                        // editing a cart line: the button says Update
} = {}) {
  const templates = TEMPLATES["pokz-02"] ?? [];
  const [build, setBuild] = useState<PokzBuild>(() => {
    const start = templates.find((t) => t.name.includes("808")) ?? templates[0];
    const r = start ? parsePokzCode(start.code) : null;
    return r && r.ok ? r.build : defaultBuild(Array(16).fill("WH"));
  });
  // SKUs (the products on top): saved in src/data/pokzModels.ts from the Studio panel below
  const skus = POKZ_SKUS;
  const shownSkus = import.meta.env.DEV ? skus : skus.filter((x) => x.enabled);
  const [skuId, setSkuId] = useState("");
  const [locks, setLocks] = useState<string[]>([]);
  const [hidden, setHidden] = useState<string[]>([]);
  const [links, setLinks] = useState<Record<string, string>>({});
  const [shieldIncluded, setShieldIncluded] = useState(false);
  const [knobsIncluded, setKnobsIncluded] = useState(false);
  const [borrowed, setBorrowed] = useState<string[]>([]);
  // the store products that sell the shield / knobs add-ons: the OPTIONAL notes link to their Etsy listings
  const [shieldProduct, setShieldProduct] = useState("");
  const [knobsProduct, setKnobsProduct] = useState("");
  const listingOf = (id: string) => PRODUCTS.find((p) => p.id === id)?.etsyUrl ?? "";
  const shieldUrl = listingOf(shieldProduct), knobsUrl = listingOf(knobsProduct);
  const kitUrl = knobsUrl || listingOf("pokz_knobs_lever");   // the Knobs & Lever kit listing (every case)   // Studio: parts of other models this SKU shows anyway   // knobs are an add-on (like the shield) unless the SKU says included   // follower part -> the part whose color it copies
  const [viewOnly, setViewOnly] = useState(false);
  const [skuEnabled, setSkuEnabled] = useState(true);
  const [skuName, setSkuName] = useState("");
  const [skuDraft, setSkuDraft] = useState("");
  const [unlocked, setUnlocked] = useState<boolean>(import.meta.env.DEV);   // Studio: edit everything, ignore the SKU locks
  const [optional, setOptional] = useState<string[]>([]);
  const [extras, setExtras] = useState<string[]>([]);   // GLB parts outside the fixed list: set by the SKU, buyers never change them
  const [studioMsg, setStudioMsg] = useState(() => (import.meta.env.DEV ? takeFlash() : ""));
  const [poOpen, setPoOpen] = useState(false);
  // opened from a link for one case (?sku=): only that case on top, so nobody customizes the wrong one by mistake
  const [showAllSkus, setShowAllSkus] = useState(() => !startSku || !POKZ_SKUS.some((k) => k.sku === startSku));   // the YOUR POCKET OPERATOR drawer
  const [sel, setSel] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);   // a swatch under the mouse, shown before the click
  const [codeIn, setCodeIn] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [padsOnly, setPadsOnly] = useState(startPadsOnly && !startKnobsOnly);   // the 16 pads sold on their own: the case is a gray ghost
  const [knobsOnly, setKnobsOnly] = useState(startKnobsOnly);   // the knobs & lever kit sold on its own: same, only the knobs
  const only = padsOnly ? "pads" : knobsOnly ? "knobs" : null;
  const special = only !== null;
  // a part sold on its own: the camera moves in on it (the knobs a bit lower than straight above, the pads top down);
  // back to the full case, it goes back to the start view
  const wasSpecial = useRef(false);
  useEffect(() => {
    const s = scene.current;
    if (!s || loading) return;
    if (knobsOnly) window.setTimeout(() => s.focusKnobs(), 60);   // after the knobs are placed (spare knob beside the case)
    else if (padsOnly) window.setTimeout(() => s.focusPads(), 60);
    else if (wasSpecial.current) s.resetView();
    wasSpecial.current = knobsOnly || padsOnly;
  }, [knobsOnly, padsOnly, loading]);   // a part sold on its own: the case rules (locks, view only, add-ons) do not apply
  const setMode = (m: "case" | "pads" | "knobs") => {
    setPadsOnly(m === "pads"); setKnobsOnly(m === "knobs");
    const [path, q = ""] = window.location.hash.slice(1).split("?");
    const p = new URLSearchParams(q);
    if (m === "case") p.delete("mode"); else p.set("mode", m);
    const qs = p.toString();
    window.history.replaceState(window.history.state, "", `#${path || "/kustomize"}${qs ? `?${qs}` : ""}`);
  };
  const [affect, setAffect] = useState<Affect>("single");
  const [flick, setFlick] = useState<Record<string, string> | null>(null);   // the shuffle after a change
  const [shieldOn, setShieldOn] = useState(false);
  const shieldRef = useRef(false);
  shieldRef.current = shieldOn;
  const flickTimer = useRef(0);

  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<HTMLDivElement>(null);   // the 3D + controls block: a click on the 3D brings it to the top (same as the FM1)
  const toEditor = () => {
    const el = editor.current; if (!el) return;
    const top = el.getBoundingClientRect().top;
    if (Math.abs(top - 76) > 12) window.setTimeout(() => el.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  };
  // picking a case: the case panel (and the 3D under it) scrolls up to just under the site header
  // (phones: the buttons themselves go right under the menu, the "PICK YOUR CASE" label and panel edge scroll out of view)
  const skuBar = useRef<HTMLDivElement>(null);
  const skuRow = useRef<HTMLDivElement>(null);
  const toSkuBar = () => {
    const phone = window.matchMedia("(max-width: 639px)").matches;
    const el = phone ? skuRow.current : skuBar.current; if (!el) return;
    const hdr = document.querySelector("nav.sticky, header");   // the site menu bar stays pinned on top
    const pinned = hdr && /sticky|fixed/.test(getComputedStyle(hdr).position) ? hdr.getBoundingClientRect().height : 0;
    const y = el.getBoundingClientRect().top + window.scrollY - pinned - (phone ? 0 : 8);
    if (Math.abs(window.scrollY - y) > 12) window.scrollTo({ top: y, behavior: "smooth" });
  };
  // picking a case puts its direct link in the address bar (#/kustomize?sku=pokz-01), ready to copy and send to a buyer.
  // replaceState: no new history entry per click, and the page does not reload
  const setUrlSku = (id: string) => {
    const [path, q = ""] = window.location.hash.slice(1).split("?");
    const p = new URLSearchParams(q);
    if (p.get("sku") === id) return;
    p.set("sku", id);
    window.history.replaceState(window.history.state, "", `#${path || "/kustomize"}?${p.toString()}`);
  };
  const toEditorRef = useRef(toEditor);
  toEditorRef.current = toEditor;
  const scene = useRef<PokzScene | null>(null);
  const [printLook, setPrintLook] = useState<PrintLook>(POKZ_PRINT_LOOK);   // Studio: live print-lines look
  const changeLook = (l: PrintLook) => { setPrintLook(l); scene.current?.setPrintLook(l); };

  // live palette: an edited color (Studio, Colors tab, this tab or another) redraws the 3D and the color wheel at once
  const all = useSyncExternalStore(colorsStore.subscribe, colorsStore.getColors);
  const palette = useMemo(() => offeredColors("pokz", all), [all]);
  const colors = palette;
  const shieldColors = useMemo(() => offeredColors("pokz-shield", all), [all]);
  // function buttons have their own affect: just the one, or all six (a mode, like the pads: pick it, then the color)
  const [fnAffect, setFnAffect] = useState<"single" | "all">("single");
  const targets = !sel ? []
    : sel.startsWith("pad_") ? padsFor(sel, affect)
    : isFn(sel) && fnAffect === "all" ? FN_BUTTONS.map((k) => `btn_${k}`)
    : [sel];

  // pads only: the order is just the legacy 16-pad code
  // an order of a SKU leaves its locked parts out ("-"): the SKU decides them (withSkuLocks), the slip never shows a color
  // the buyer could not pick
  const code = knobsOnly ? formatKnobKit(kitOf(build))
    : padsOnly ? legacyCode(build.pads)
    : formatPokzCode({ ...withLinks(build, links), device: build.device || myPoId() }, false, [], skuId ? { locks, viewOnly } : undefined);
  const legacy = legacyCode(build.pads);
  // the pad themes are drawn on the current case: its faceplate, bezel, buttons and knobs
  const thumbLook = (() => {
    const b = withLinks(build, links);
    return { face: b.faceplate, bezel: b.bezel, fn: FN_BUTTONS.map((k) => b.fn[k]) as PokzLook["fn"], play: b.play, knobs: [b.knob1, b.knob2] as [string, string] };
  })();
  const theme = templates.find((t) => t.code === legacy)?.name ?? null;

  useEffect(() => {
    if (!host.current) return;
    const s = new PokzScene(host.current);
    // reads the palette at draw time, never a copy taken when the 3D was made
    s.colorOf = {
      hex: (id) => colorsStore.getColorById(id)?.hex ?? "#888888",
      translucent: (id) => !!colorsStore.getColorById(id)?.translucent,
    };
    s.onPick = (t) => {
      setPreview(null);
      if (shieldRef.current) { setShieldOn(false); return; }   // editing needs the shield out of the way
      setSel(t);
      if (t) toEditorRef.current();
      // editing the keys (pads, function buttons, play): zoom to the case top view
      if (t && (t.startsWith("pad_") || t.startsWith("btn_"))) scene.current?.focusKeys();
      else if (t) scene.current?.focusPart([t]);   // any other part: it becomes the orbit pivot (like the FM1)
    };
    s.onHover = setHover;
    scene.current = s;
    if (import.meta.env.DEV) (window as unknown as { __pokz?: PokzScene }).__pokz = s;   // Studio debugging
    // the prototype shows POKZ-02 until the model picker (POKZ-01, POKZ-02, KOII) comes with the Studio models
    s.load(GLB).then(() => {
      setOptional(s.optionalParts()); setExtras(s.extraParts); setLoading(false);
      s.preloadScreens(POKZ_DEVICES.map((d) => screenUrls(d.id)));
    }).catch(() => setMsg("Could not load the 3D model."));
    return () => { s.dispose(); scene.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const s = scene.current;
    if (!s || loading) return;
    const shown = withLinks(preview ? targets.reduce((b, t) => withColor(b, kitPart(t, knobsOnly), preview), build) : build, links);
    s.setColors({ ...sceneColors(shown), ...(knobsOnly ? { knob1: shown.kitKnob1, knob2: shown.kitKnob2 } : {}), ...(flick ?? {}) });
    s.setVisibility(tagOf(build.model), hidden, borrowed);
    // cases: 2 knobs (hidden when not added). The kit: lever on slot 1, knob 2 on slot 2, knob 1 beside the case
    s.setKnobs(knobsOnly ? "LK" : "KK", knobsOnly || !build.knobsOff, knobsOnly);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [build, preview, sel, affect, fnAffect, flick, loading, hidden, links, borrowed, knobsOnly, all]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { scene.current?.select(targets); }, [sel, affect, fnAffect, loading]);
  useEffect(() => { scene.current?.setShield(shieldOn); if (shieldOn) setSel(null); }, [shieldOn]);
  useEffect(() => () => clearInterval(flickTimer.current), []);

  /** Shuffle these parts through random palette colors for a moment, settling one by one, with the glitch sound. */
  const shuffle = (parts: string[]) => {
    if (!parts.length || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ids = palette.map((c) => c.id);
    const settle = parts.map((p) => {
      const i = p.startsWith("pad_") ? Number(p.slice(4)) - 1 : 0;
      return 40 + Math.floor(i / 4) * 45 + Math.random() * 70;
    });
    const end = Math.max(...settle);
    playGlitch(end + 40);
    clearInterval(flickTimer.current);
    const t0 = performance.now();
    const step = () => {
      const t = performance.now() - t0;
      if (t >= end) { clearInterval(flickTimer.current); setFlick(null); return; }
      const f: Record<string, string> = {};
      parts.forEach((p, k) => { if (t < settle[k]) f[p] = ids[(Math.random() * ids.length) | 0]; });
      setFlick(f);
    };
    flickTimer.current = window.setInterval(step, 38);
    step();
  };
  useEffect(() => {
    const s = scene.current;
    if (!s) return;
    const rulesOn = !unlocked;
    // pads only: the pads are the product, the case rules (locks, view only) do not apply to them
    // knobs left out (an add-on the buyer did not add): they can't be picked until "Add custom knobs"
    const knobOff = (t: string) => !!build.knobsOff && ["knob1", "knob2", "lever_handle"].includes(t);
    s.targetOf = targetFor(only, (t) => rulesOn && !special && (viewOnly || locks.includes(lockKey(t)) || extras.includes(t) || knobOff(t)), links);
    if (!loading) s.setOnly(only);
  }, [only, special, loading, unlocked, viewOnly, locks, extras, links, build.knobsOff]);

  // the buyer's PO model: remembered in this browser, kept when a SKU or code is loaded without one
  const myPo = build.device || (() => { try { return localStorage.getItem(MY_PO) ?? ""; } catch { return ""; } })() || DEFAULT_DEVICE;
  const po = POKZ_DEVICES.find((d) => d.id === myPo) ?? POKZ_DEVICES[0];
  useEffect(() => {
    if (!loading) scene.current?.setDevice(po.accent, screenUrls(po.id));
  }, [po, loading]);
  const phone = typeof window !== "undefined" && window.innerWidth < 640;
  const swipeX = useRef(0);
  const swipeUsed = useRef(false);
  const poLabel = useRef<HTMLSpanElement>(null);
  const stepPo = (dir: number) => {
    const i = POKZ_DEVICES.findIndex((d) => d.id === po.id);
    // the name slides in from the side it came from (no jump)
    poLabel.current?.animate?.([{ transform: `translateX(${dir * 24}px)`, opacity: 0.3 }, { transform: "translateX(0)", opacity: 1 }],
      { duration: 220, easing: "cubic-bezier(.2,.8,.2,1)" });
    pickPo(POKZ_DEVICES[(i + dir + POKZ_DEVICES.length) % POKZ_DEVICES.length].id);
  };
  const pickPo = (id: string) => {
    setBuild((b) => ({ ...b, device: id }));
    scene.current?.focusDevice();   // glide in on the PO's screen so the change is seen
    try { localStorage.setItem(MY_PO, id); } catch { /* private mode */ }
  };

  /** Load a SKU: its colors, its rules, the parts it shows. */
  const applySku = (x: PokzSku) => {
    const r = parsePokzCode(x.code);
    if (r.ok) setBuild((b) => keepKit(b, { ...r.build, sku: x.sku, device: b.device }));
    setSkuId(x.sku); setLocks(x.locks); setHidden(x.hidden); setViewOnly(x.viewOnly); setLinks(x.links ?? {}); setShieldIncluded(!!x.shieldIncluded); setKnobsIncluded(!!x.knobsIncluded); setBorrowed(x.borrowed ?? []); setShieldProduct(x.shieldProduct ?? ""); setKnobsProduct(x.knobsProduct ?? "");
    // knobs as an add-on (not included, not locked): they start left out, the buyer adds them with "Add custom knobs"
    const knobsAddOn = !x.knobsIncluded && !x.viewOnly && !(x.locks.includes("knob1") && x.locks.includes("knob2"));
    setBuild((b) => ({ ...b, knobsOff: knobsAddOn }));
    setSkuEnabled(x.enabled); setSkuName(x.name); setSkuDraft(x.sku);
    setSel(null);
    try { sessionStorage.setItem(LAST_SKU, x.sku); } catch { /* no storage */ }
  };
  // open the SKU you were on (the page reloads after a Studio save), or the first one
  useEffect(() => {
    let last = "";
    try { last = sessionStorage.getItem(LAST_SKU) ?? ""; } catch { /* no storage */ }
    const r = initialCode ? parsePokzCode(initialCode) : null;
    const fromCode = r && r.ok && !r.legacy ? shownSkus.find((k) => k.sku === r.build.sku) : undefined;
    const linked = startSku ? shownSkus.find((k) => k.sku === startSku) : undefined;
    const x = fromCode ?? linked ?? shownSkus.find((k) => k.sku === last) ?? shownSkus[0];
    if (x) applySku(x);
    // a code from the cart wins over the SKU colors (an old 16-pad code only sets the pads)
    if (r && r.ok) setBuild((b) => (r.legacy ? { ...b, pads: r.build.pads }
      : keepKit(b, { ...(fromCode ? withSkuLocks(r.build, fromCode) : r.build), device: r.build.device || b.device })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Studio: write the SKU list with the current state saved as `id`. */
  const saveSku = async (id: string, asNew: boolean) => {
    const clean = id.trim();
    if (!clean) return setStudioMsg("Pick the product this SKU is first.");
    if (asNew && skus.some((k) => k.sku === clean)) return setStudioMsg(`${clean} already exists: pick another id or update it.`);
    const entry: PokzSku = {
      sku: clean, name: skuName.trim() || clean, enabled: skuEnabled, viewOnly,
      code: formatPokzCode({ ...withLinks(build, links), sku: clean }, true, borrowed), locks: [...locks], hidden: [...hidden],
      ...(Object.keys(links).length ? { links: { ...links } } : {}),
      ...(shieldIncluded ? { shieldIncluded: true } : {}),
      ...(knobsIncluded ? { knobsIncluded: true } : {}),
      ...(borrowed.length ? { borrowed: [...borrowed] } : {}),
      ...(shieldProduct ? { shieldProduct } : {}),
      ...(knobsProduct ? { knobsProduct } : {}),
    };
    const list = asNew ? [...skus, entry] : skus.map((k) => (k.sku === clean ? entry : k));
    try { sessionStorage.setItem(LAST_SKU, clean); } catch { /* no storage */ }
    setFlash(`Saved ${clean}.`);
    if (!(await savePokzSkus(list))) setStudioMsg("Could not save: is the Studio (local dev server) running?");
  };
  const deleteSku = async () => {
    if (!skuId || !confirm(`Delete ${skuId}? Old orders with T=${skuId} still decode by their colors.`)) return;
    try { sessionStorage.removeItem(LAST_SKU); } catch { /* no storage */ }
    setFlash(`Deleted ${skuId}.`);
    await savePokzSkus(skus.filter((k) => k.sku !== skuId));
  };
  // products that use this Kustomizer: turned on in the Products tab ("3D Kustomizer")
  const products3d = PRODUCTS.filter((p) => p.kustomizer3d);
  const rules = !unlocked;                       // buyers (or the Studio previewing as a buyer) follow the SKU rules
  const padsLocked = knobsOnly || (rules && !padsOnly && (viewOnly || locks.includes("pads")));

  const paint = (id: string) => {
    if (!targets.length) return;
    if (rules && !special && (viewOnly || targets.some((t) => locks.includes(lockKey(t)) || extras.includes(t)))) return;
    setPreview(null);
    setBuild((b) => targets.reduce((n, t) => withColor(n, kitPart(t, knobsOnly), id), b));
    shuffle(targets);
  };

  // One code box for every POKZ product: whatever code is pasted, the page switches to the product it belongs to and
  // says so (a case code in Pads only, a knobs & lever code while doing the case...), so a buyer never gets stuck.
  const apply = () => {
    if (isFm1Code(codeIn)) return setMsg("This is an FM1_Kz code: open the FM1_Kz Kustomizer (top of the page) to load it.");
    // a knobs & lever code anywhere in the text (alone, or next to a case code from the same order): it fills the kit,
    // which keeps its own colors, and the rest of the text is read as the case / pads code
    const cleaned = codeIn.replace(/\s/g, "").replace(/\/+(?=\|)/g, "").replace(/\/+$/, "");
    const kitCode = findKnobKit(codeIn);
    if (!kitCode && isKnobKit(codeIn)) { const k = parseKnobKit(codeIn); if (!k.ok) return setMsg(k.error); }
    if (kitCode) {
      const k = parseKnobKit(kitCode);
      if (!k.ok) return setMsg(k.error);
      setBuild((b) => ({ ...b, kitKnob1: k.knob1, kitKnob2: k.knob2, lever: k.lever, handle: k.handle }));
      setSel(null);
      const rest = cleaned.replace(kitCode, "").replace(/^[/|]+|[/|]+$/g, "");
      if (!/[A-Z]{2}_[A-Z]{2}/.test(rest)) {   // just the kit
        setMode("knobs");
        setCodeIn("");
        return setMsg(knobsOnly ? "Knobs & lever code loaded." : "Knobs & lever code detected: switched to Knobs & lever.");
      }
      const rc = parsePokzCode(rest);
      if (!rc.ok) { setMode("knobs"); setCodeIn(""); return setMsg(`Knobs & lever code loaded. The other code: ${rc.error}`); }
      if (rc.legacy) { setMode("pads"); setBuild((b) => ({ ...b, pads: rc.build.pads })); }
      else {
        setMode("case");
        const x = shownSkus.find((k2) => k2.sku === rc.build.sku);
        if (x) { applySku(x); setUrlSku(x.sku); }
        setBuild((b) => keepKit(b, { ...(x ? withSkuLocks(rc.build, x) : rc.build), device: rc.build.device || b.device }));
      }
      shuffle([...PAD_PARTS]);
      setCodeIn("");
      return setMsg(`Loaded: ${rc.legacy ? "pads" : "case"} + Knobs & Lever kit (open "Knobs & lever" to see the kit).`);
    }
    const r = parsePokzCode(codeIn);
    if (!r.ok) return setMsg(r.error);
    let note = "";
    if (r.legacy) {
      // 16 pads only: on the knobs & lever kit it can only mean a pads order
      if (knobsOnly) { setMode("pads"); note = "Pads code detected: switched to Pads only."; }
      else if (padsLocked) return setMsg("The pads of this case can't be changed.");
      setBuild((b) => ({ ...b, pads: r.build.pads }));    // an old 16-pad code: just the pads, the case stays
    } else {
      if (special) { setMode("case"); note = "Case code detected: switched to Full case."; }
      const x = shownSkus.find((k) => k.sku === r.build.sku);
      if (x) { applySku(x); setUrlSku(x.sku); }
      setBuild((b) => keepKit(b, { ...(x ? withSkuLocks(r.build, x) : r.build), device: r.build.device || b.device }));
    }
    setSel(null);
    shuffle([...PAD_PARTS]);
    setMsg(note || (r.legacy ? "Pad colors loaded." : "Code loaded."));
    setCodeIn("");
  };

  /** Save Image: a picture of the 3D view as it is now. */
  const saveImage = () => {
    const url = scene.current?.snapshot();
    if (!url) return;
    const a = document.createElement("a");
    a.href = url;
    a.download = `kumodot-${(skuName || "pokz").replace(/[^\w-]+/g, "-").toLowerCase()}.png`;
    a.click();
  };

  // a view-only case: nothing to click, say so instead of "click a part"
  const viewing = rules && !special && viewOnly;
  const knobsAddOn = !!skuId && !knobsIncluded && !viewOnly && !(locks.includes("knob1") && locks.includes("knob2")) && !special;
  const knobFocus = !viewing && !special && ["knob1", "knob2", "lever", "lever_handle"].includes(sel ?? hover ?? "");
  const shownLabel = viewing ? "VIEW ONLY" : hover ? partLabel(hover, build.knobs) : sel ? partLabel(sel, build.knobs) : "CLICK A PART";

  return (
    <div className={embedded ? "" : "max-w-7xl 2xl:max-w-[1560px] mx-auto px-4 py-8"}>
      {!embedded && (
        <div className="text-center mb-4">
          <GlitchTitle as="h1" className="ks text-3xl text-text-primary" text="KUSTOMIZER 3D" />
          <p className="text-sm text-text-secondary mt-1">Protective case for Teenage Engineering Pocket Operator</p>
        </div>
      )}

      {/* the products: one SKU per case made in the Studio (KOII, POKZ-01, POKZ-02). A selection bar inside an orange panel
          that the "Pocket Operator cases" card above opens into (a folder tab), so the cases read as its sub-options.
          One line on phones: "Case" is dropped from the names. */}
      <div ref={skuBar} className={`border-2 border-accent bg-surface-card p-2.5 sm:p-3 mb-3 sm:mb-5 ${embedded ? "max-w-[34.5rem] mx-auto" : ""}`}>
        {knobsOnly ? (
          // the kit is its own product: no case to pick here
          <>
            <p className="mono text-[11px] text-text-muted mb-1">YOUR KIT</p>
            <p className="ks text-lg sm:text-2xl text-text-primary leading-none">EXTRA KNOBS &amp; LEVER KIT</p>
          </>
        ) : (<>
        <p className="mono text-[11px] text-text-muted mb-1.5">PICK YOUR CASE</p>
        {shownSkus.length ? (
          <div className="flex items-stretch gap-2">
            <div ref={skuRow} className="flex flex-1 min-w-0 overflow-x-auto border border-border" role="tablist" aria-label="Case model">
              {shownSkus.filter((x) => showAllSkus || x.sku === skuId).map((x, i) => (
                <button key={x.sku} role="tab" aria-selected={skuId === x.sku}
                  onClick={() => { if (x.sku !== skuId) { setShieldOn(false); scene.current?.resetView(); scene.current?.dropIn(); } applySku(x); setUrlSku(x.sku); toSkuBar();
                    if (x.sku !== skuId) window.setTimeout(() => scene.current?.spinKnobs(), 80); }}
                  className={`ks flex-1 min-w-[5.5rem] px-1 py-2 sm:py-2.5 text-sm sm:text-lg whitespace-nowrap cursor-pointer transition-colors duration-200 ${i ? "border-l border-border" : ""}
                    ${skuId === x.sku ? "bg-accent text-surface" : "text-text-secondary hover:text-text-primary hover:bg-surface"} ${x.enabled ? "" : "opacity-50"}`}>
                  {x.name.replace(/\s*case$/i, "")}{!x.enabled && <span className="mono text-[10px] ml-1.5">OFF</span>}
                </button>
              ))}
            </div>
            {!showAllSkus && shownSkus.length > 1 && (
              <button onClick={() => setShowAllSkus(true)} className="self-center text-xs text-text-muted underline hover:text-accent cursor-pointer whitespace-nowrap">Other cases</button>
            )}
          </div>
        ) : <p className="text-xs text-text-muted">No SKUs yet. Make one in the Studio panel below.</p>}
        </>)}
      </div>
      {import.meta.env.DEV && (
        <p className="mb-3 text-center text-[11px] text-text-muted">
          <span className="mono text-accent mr-2">STUDIO</span>
          POKZ 3D Kustomizer v{PROTO_VERSION}
        </p>
      )}

      {!padsLocked && <ThemeFilmstrip
        aspect="aspect-[3/4]"
        items={templates.map((t) => ({ id: t.name, name: t.name, thumb: <PokzThumb code={t.code} look={thumbLook} />, removable: false }))}
        activeId={theme}
        onSelect={(id) => {
          const t = templates.find((x) => x.name === id);
          const r = t && parsePokzCode(t.code);
          if (r && r.ok) { setBuild((b) => ({ ...b, pads: r.build.pads })); shuffle([...PAD_PARTS]); }   // a theme sets the pads, the rest stays
        }}
        onRemove={() => {}}
      />}

      <div ref={editor} style={{ scrollMarginTop: 76 }} className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] items-start">
        {/* 3D */}
        <div className="sticky top-[73px] z-30 min-w-0 self-start bg-[#0d0d0c]/95 backdrop-blur pb-2 -mx-4 px-4 lg:mx-0 lg:px-0 lg:bg-transparent lg:backdrop-blur-none lg:top-[88px]">
          <div className="relative" data-keep-radial>
            <div ref={host} className="w-full h-[46vh] min-h-[280px] sm:h-auto sm:aspect-[4/3] sm:max-h-[32vh] lg:max-h-none rounded-xl overflow-hidden border border-border bg-[#1f2125]" />
            {loading && <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-text-muted">Loading 3D preview…</p>}
            {/* add-ons that are not part of the case: the shield (while it is on) and the knobs (while one is picked or
                pointed at) say whether this product includes them */}
            {(shieldOn || knobFocus) && (
              <div className="pointer-events-none absolute inset-x-0 top-12 flex flex-col items-center gap-1.5 z-10">
                {shieldOn && <AddOnNote what="SHIELD" included={shieldIncluded} url={shieldUrl} />}
                {knobFocus && <AddOnNote what="KNOBS" included={knobsIncluded} url={knobsUrl} />}
              </div>
            )}
            {/* the case being customized: bottom right, in the space the start view leaves free (the case sits on the left).
                It steps aside while the colors are open, they use that side. */}
            {skuName && !sel && (
              <div className="pointer-events-none absolute right-2 bottom-10 sm:right-3 sm:bottom-11 z-10 text-right">
                <span className="ks block text-lg sm:text-3xl leading-none text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)]">{knobsOnly ? "KNOBS & LEVER" : skuName.replace(/[\s_-]*case$/i, "")}</span>
                {padsOnly && <span className="mono block mt-1 text-[10px] sm:text-xs text-accent">PADS ONLY</span>}
                {knobsOnly && <span className="mono block mt-1 text-[10px] sm:text-xs text-accent">KIT · SOLD SEPARATELY</span>}
              </div>
            )}
            {/* same note as the FM1 view: the 3D is a light preview, not the print model */}
            <span className="pointer-events-none absolute right-2 top-2 hidden sm:block mono text-[8px] leading-none tracking-wider text-white/45">LOW-POLY PREVIEW · FOR ILLUSTRATION ONLY</span>
            <div className="pointer-events-none absolute left-2 top-2 sm:left-3 sm:top-3 bg-black/60 px-2 py-1 sm:px-2.5 sm:py-1.5">
              <span className="ks block text-[11px] sm:text-xl leading-none text-white">{shownLabel}</span>
            </div>
            {sel && (
              <RadialColorMenu colors={colors} currentId={colorOfPart(build, kitPart(sel, knobsOnly))} title={partLabel(sel, build.knobs)}
                onPick={paint} onPreview={setPreview} onClose={() => { setPreview(null); setSel(null); }} />
            )}
            {/* YOUR P.O. MODEL: a tab at the bottom center, the models slide up over the 3D view (like DEVICE COLOR on the FM1) */}
            {!sel && !special && (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 overflow-hidden rounded-b-xl">
                <div className="transition-transform duration-300 ease-out" style={{ transform: poOpen ? "translateY(0)" : "translateY(calc(100% - 32px))" }}>
                  <div className="flex justify-center">
                    {/* phone: no drawer (it would cover the whole 3D). Swipe the tab sideways, or tap its arrows, to step through the models */}
                    <button
                      onClick={(e) => {
                        if (!phone) return setPoOpen(!poOpen);
                        const r = e.currentTarget.getBoundingClientRect();
                        stepPo(e.clientX < r.left + r.width / 2 ? -1 : 1);   // phone: tap the left or right half
                      }}
                      onPointerDown={(e) => { swipeX.current = e.clientX; }}
                      onPointerUp={(e) => {
                        const dx = e.clientX - swipeX.current;
                        if (phone && Math.abs(dx) > 30) { e.preventDefault(); swipeUsed.current = true; stepPo(dx < 0 ? 1 : -1); }
                      }}
                      onClickCapture={(e) => { if (swipeUsed.current) { swipeUsed.current = false; e.stopPropagation(); e.preventDefault(); } }}
                      aria-expanded={phone ? undefined : poOpen} aria-label={phone ? "Your P.O. model: swipe or tap the arrows to change" : undefined}
                      className="pointer-events-auto group relative h-8 min-w-[230px] px-12 cursor-pointer touch-pan-y select-none">
                      <svg viewBox="0 0 190 32" preserveAspectRatio="none" className="absolute inset-0 w-full h-full text-border-light group-hover:text-accent transition-colors" aria-hidden="true">
                        <path d="M0 32 C16 32 18 1 34 1 L156 1 C172 1 174 32 190 32 Z" fill="rgba(13,13,12,0.45)" stroke="currentColor" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                      </svg>
                      <span className="relative flex h-full items-center justify-center gap-2 pt-0.5 whitespace-nowrap">
                        {/* arrows on the tab while it is closed; open, the drawer has its own arrows around the models */}
                        {(phone || !poOpen) && <span role="button" aria-label="Previous model" className="text-accent text-xl font-bold leading-none mr-1 px-1 hover:text-white"
                          onClick={(e) => { e.stopPropagation(); stepPo(-1); }}>‹</span>}
                        <span className="w-4 h-4 rounded-full border border-white/40" style={{ background: po.accent }} />
                        <span className="mono text-[10px] tracking-wider text-white/55 group-hover:text-white/80">{phone ? "" : "YOUR P.O. MODEL · "}<span ref={poLabel} className="inline-block text-white/85 text-center" style={{ width: `${PO_NAME_CH}ch` }}>{po.name}</span></span>
                        {(phone || !poOpen) && <span role="button" aria-label="Next model" className="text-accent text-xl font-bold leading-none ml-1 px-1 hover:text-white"
                          onClick={(e) => { e.stopPropagation(); stepPo(1); }}>›</span>}
                      </span>
                    </button>
                  </div>
                  <div className="pointer-events-auto border-t border-border-light bg-[#0d0d0c]/70 backdrop-blur-[3px] px-3 py-3">
                    {/* 3 models at a time, arrows (or a swipe) step through the rest */}
                    <SwipePicker items={POKZ_DEVICES} current={Math.max(0, POKZ_DEVICES.findIndex((d) => d.id === po.id))}
                      onPick={(i) => pickPo(POKZ_DEVICES[i].id)} keyOf={(d) => d.id}
                      render={(d, picked) => (
                        <span style={{ width: `${PO_NAME_CH + 4}ch` }} className={`flex items-center justify-center gap-1.5 px-2 min-h-8 border text-[11px] whitespace-nowrap mono ${picked ? "border-accent text-accent" : "border-border-light text-text-primary hover:border-accent"}`}>
                          <span className="w-3 h-3 rounded-full border border-white/30" style={{ background: d.accent }} />
                          {d.name}{d.special && <span className="text-text-muted">★</span>}
                        </span>
                      )} />
                  </div>
                </div>
              </div>
            )}
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-2 min-h-9" data-keep-radial>
            {sel?.startsWith("pad_") ? (
              <>
                <span className="mono text-text-muted">AFFECT:</span>
                {(["single", "column", "row", "all"] as Affect[]).map((a) => (
                  <button key={a} onClick={() => setAffect(a)}
                    className={`px-3 min-h-8 border text-xs uppercase cursor-pointer ${affect === a ? "border-accent text-accent" : "border-border text-text-secondary hover:border-accent"}`}>
                    {a}
                  </button>
                ))}
              </>
            ) : sel && isFn(sel) ? (
              <>
                <span className="mono text-text-muted">AFFECT:</span>
                {(["single", "all"] as const).map((a) => (
                  <button key={a} onClick={() => setFnAffect(a)}
                    className={`px-3 min-h-8 border text-xs uppercase cursor-pointer ${fnAffect === a ? "border-accent text-accent" : "border-border text-text-secondary hover:border-accent"}`}>
                    {a === "all" ? "all function buttons" : a}
                  </button>
                ))}
              </>
            ) : !special ? (
              <>
                {knobsAddOn && (
                  <span className="inline-flex">
                    {/* this case comes without knobs: they come with the Knobs & Lever kit, its own product and mode */}
                    <button onClick={() => { setSel(null); setShieldOn(false); setMode("knobs"); }}
                      title="The Knobs & Lever kit is sold separately"
                      className="px-3 min-h-8 border border-border text-xs text-text-secondary hover:border-accent cursor-pointer">
                      Add the Knobs &amp; Lever kit
                    </button>
                    <BuyBag url={kitUrl} what="Knobs & Lever kit" />
                  </span>
                )}
                <span className="inline-flex">
                  <button onClick={() => setShieldOn(!shieldOn)}
                    className={`px-3 min-h-8 border text-xs cursor-pointer ${shieldOn ? "border-accent text-accent" : "border-border text-text-secondary hover:border-accent"}`}>
                    {shieldOn ? "Remove the Shield" : "Check with the Shield"}
                  </button>
                  {!shieldIncluded && <BuyBag url={shieldUrl} what="shield" />}
                </span>
                {shieldOn && shieldColors.map((c) => (
                  <button key={c.id} title={c.name} aria-label={c.name}
                    onClick={() => setBuild((b) => ({ ...b, shield: c.id }))}
                    className={`w-8 h-8 rounded-full border-2 cursor-pointer ${build.shield === c.id ? "border-accent" : "border-[#6b6a66]"}`}
                    style={getSwatchStyle(c.id)} />
                ))}
              </>
            ) : knobsOnly ? (
              // the kit is never part of a case: say it plainly, with the way to buy it
              <span className="inline-flex items-stretch max-w-full">
                <span className="px-3 py-1.5 border border-accent text-xs text-text-secondary text-left">
                  <span className="text-accent">Extra Knobs &amp; Lever kit:{" "}
                    {cleanUrl(kitUrl)
                      ? <a href={cleanUrl(kitUrl)} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-text-primary">SOLD SEPARATELY ↗</a>
                      : "SOLD SEPARATELY"}</span> (1 lever + 2 knobs). Not included with any case.
                  {" "}Cases that come with knobs keep their own 2 knobs.
                </span>
                <BuyBag url={kitUrl} what="Knobs & Lever kit" />
              </span>
            ) : null}
          </div>
          <p className="mono text-center mt-1">
            LOADED: <span className="text-accent">{(theme ?? "Custom").toUpperCase()}</span>
          </p>
        </div>

        <div className="space-y-5 min-w-0">
          {/* the product switch is for the Studio only: buyers reach Pads only / Knobs & lever through their own links
              (?mode=pads / ?mode=knobs, from those listings), a pasted code, or "Add the Knobs & Lever kit" on a case
              without knobs. A normal visit shows only the cases. */}
          {import.meta.env.DEV && <section>
            <h2 className="ks text-xl text-text-primary mb-2">PRODUCT <span className="mono text-[10px] text-text-muted align-middle">STUDIO ONLY</span></h2>
            <div className="flex gap-2">
              {([["case", "Full case"], ["pads", "Pads only"], ["knobs", "Knobs & lever"]] as ["case" | "pads" | "knobs", string][]).map(([v, l]) => (
                <button key={l} onClick={() => { setSel(null); setShieldOn(false); setMode(v); }}
                  className={`px-3 py-1.5 border text-sm cursor-pointer ${(only ?? "case") === v ? "border-accent text-text-primary" : "border-border text-text-secondary hover:border-accent"}`}>
                  {l}
                </button>
              ))}
            </div>
          </section>}


          <section>
            <label htmlFor="pokz3d-code" className="block text-sm font-medium text-text-secondary mb-1">{knobsOnly ? "Knobs & lever code (PKK1)" : "Theme Code (old 16-pad codes work too)"}</label>
            <div className="flex gap-2">
              <input id="pokz3d-code" value={codeIn} onChange={(e) => setCodeIn(e.target.value)} onKeyDown={(e) => e.key === "Enter" && apply()}
                placeholder={knobsOnly ? "PKK1|K=..|V=..|H=..|.." : "BK_WH_BK_WH/WH_BK_WH_BK/...|PK1|..."}
                className="flex-1 min-w-0 p-2.5 bg-surface-card border border-border rounded-lg text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none font-mono text-sm" />
              <button onClick={apply} className="px-4 py-2.5 bg-accent text-surface font-medium rounded-lg hover:bg-accent-hover cursor-pointer">Apply</button>
            </div>
            {msg && <p className="text-xs text-text-muted mt-1">{msg}</p>}
          </section>

          <CodeOutput code={code} onExportImage={saveImage} onAddToCart={onAddToCart ? () => onAddToCart(code) : undefined} editMode={editMode} />

          {import.meta.env.DEV && (
            <section className="border border-accent/60 p-4 space-y-4" data-keep-radial>
              <h2 className="ks text-xl text-text-primary">STUDIO · SKU {skuId && <span className="text-accent">{skuId}</span>}</h2>
              {studioMsg && <p className="text-xs text-accent">{studioMsg}</p>}

              <div className="flex gap-2">
                {([[true, "Edit (all unlocked)"], [false, "Preview as buyer"]] as [boolean, string][]).map(([v, l]) => (
                  <button key={l} onClick={() => { setSel(null); setUnlocked(v); }}
                    className={`px-3 py-1.5 border text-xs cursor-pointer ${unlocked === v ? "border-accent text-accent" : "border-border text-text-secondary hover:border-accent"}`}>{l}</button>
                ))}
              </div>

              <div>
                <p className="mono text-text-muted mb-1">CASE MODEL</p>
                <div className="flex gap-2">
                  {MODELS.map((m) => (
                    <button key={m.code} onClick={() => { setSel(null); setBuild((b) => ({ ...b, model: m.code })); }}
                      className={`px-3 py-1.5 border text-xs cursor-pointer ${build.model === m.code ? "border-accent text-text-primary" : "border-border text-text-secondary hover:border-accent"}`}>{m.name}</button>
                  ))}
                </div>
              </div>

              <div>
                <p className="mono text-text-muted mb-1">LOCKED FOR BUYERS</p>
                <label className="flex items-center gap-2 text-sm text-text-primary mb-2 cursor-pointer">
                  <input type="checkbox" checked={viewOnly} onChange={(e) => setViewOnly(e.target.checked)} className="accent-[#FF5A1F]" />
                  View only (nothing can be changed)
                </label>
                <div className={`grid grid-cols-2 gap-1 ${viewOnly ? "opacity-40 pointer-events-none" : ""}`}>
                  {LOCKS.map(([k, l]) => (
                    <label key={k} className="flex items-center gap-2 text-xs text-text-secondary cursor-pointer">
                      <input type="checkbox" checked={locks.includes(k)} className="accent-[#FF5A1F]"
                        onChange={(e) => setLocks((x) => (e.target.checked ? [...x, k] : x.filter((y) => y !== k)))} />
                      {l}
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <p className="mono text-text-muted mb-1">LINKED COLORS</p>
                <p className="text-[11px] text-text-muted mb-1">A linked part always has the color of the part it follows (POKZ-01: bezel follows faceplate). Clicking it edits that part.</p>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                  {[...LINKABLE, ...extras.filter((n) => onModel(n, tagOf(build.model)) || borrowed.includes(n))].map((f) => (
                    <label key={f} className="flex items-center justify-between gap-2 text-xs text-text-secondary">
                      <span className="font-mono truncate">{f}</span>
                      <select value={links[f] ?? ""} className="min-w-0 max-w-[60%] bg-surface-card border border-border text-text-primary text-xs p-1 cursor-pointer"
                        onChange={(e) => setLinks((l) => { const n = { ...l }; if (e.target.value) n[f] = e.target.value; else delete n[f]; return n; })}>
                        <option value="">own color</option>
                        {[...LINKABLE, ...extras].filter((x) => x !== f).map((x) => <option key={x} value={x}>= {x}</option>)}
                      </select>
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <p className="mono text-text-muted mb-1">PARTS THAT SHOW</p>
                <div className="grid grid-cols-2 gap-1">
                  {optional.filter((n) => onModel(n, tagOf(build.model))).map((n) => (
                    <label key={n} className="flex items-center gap-2 text-xs text-text-secondary cursor-pointer">
                      <input type="checkbox" checked={!hidden.includes(n)} className="accent-[#FF5A1F]"
                        onChange={(e) => setHidden((x) => (e.target.checked ? x.filter((y) => y !== n) : [...x, n]))} />
                      {/* click the name to color that part (handy for small parts like the badges) */}
                      <button type="button" onClick={(e) => { e.preventDefault(); setSel(LIST_TARGET[n] ?? n); }}
                        className="font-mono text-left hover:text-accent cursor-pointer" title="Color this part">{n}</button>
                    </label>
                  ))}
                </div>
                <p className="text-[11px] text-text-muted mt-1">This model's parts. Parts tagged for another model are below.</p>
                {/* a theme that mixes parts: borrow a part of another model for this SKU only. Check the 3D: it was modeled
                    for its own case and may not sit right on this one */}
                {optional.some((n) => !onModel(n, tagOf(build.model))) && (
                  <>
                    <p className="mono text-text-muted mt-3 mb-1">FROM OTHER MODELS (this SKU only)</p>
                    <div className="grid grid-cols-2 gap-1">
                      {optional.filter((n) => !onModel(n, tagOf(build.model))).map((n) => (
                        <label key={n} className={`flex items-center gap-2 text-xs cursor-pointer ${borrowed.includes(n) ? "text-text-secondary" : "text-text-muted opacity-70"}`}>
                          <input type="checkbox" checked={borrowed.includes(n) && !hidden.includes(n)} className="accent-[#FF5A1F]"
                            onChange={(e) => {
                              setBorrowed((x) => (e.target.checked ? [...new Set([...x, n])] : x.filter((y) => y !== n)));
                              if (e.target.checked) setHidden((x) => x.filter((y) => y !== n));
                            }} />
                          <button type="button" disabled={!borrowed.includes(n)} onClick={(e) => { e.preventDefault(); setSel(LIST_TARGET[n] ?? n); }}
                            className="font-mono text-left enabled:hover:text-accent enabled:cursor-pointer" title="Color this part">{n}</button>
                        </label>
                      ))}
                    </div>
                    <p className="text-[11px] text-text-muted mt-1">Modeled for another case: check in the 3D that it sits right before saving.</p>
                  </>
                )}
              </div>

              <div>
                <p className="mono text-text-muted mb-1">PRINT LOOK (all POKZ models)</p>
                <div className="grid grid-cols-[120px_1fr_48px] gap-x-2 gap-y-1 items-center">
                  {LOOK_SLIDERS.map(([k, l, min, max, step]) => (
                    <label key={k} className="contents text-xs text-text-secondary">
                      <span>{l}</span>
                      <input type="range" min={min} max={max} step={step} value={printLook[k]} className="accent-[#FF5A1F]"
                        onChange={(e) => changeLook({ ...printLook, [k]: Number(e.target.value) })} />
                      <span className="font-mono text-right">{+printLook[k].toFixed(3)}</span>
                    </label>
                  ))}
                </div>
                <label className="flex items-center gap-2 text-xs text-text-secondary mt-1 cursor-pointer">
                  <input type="checkbox" checked={printLook.knobLines} className="accent-[#FF5A1F]"
                    onChange={(e) => changeLook({ ...printLook, knobLines: e.target.checked })} />
                  Rings on knobs and lever
                </label>
                <div className="flex gap-2 mt-2">
                  <button onClick={async () => setStudioMsg((await savePrintLook(printLook)) ? "Print look saved (src/data/pokzLook.ts)." : "Could not save: is the Studio (local dev server) running?")}
                    className="px-3 py-1.5 border border-accent text-accent text-xs cursor-pointer hover:bg-accent hover:text-surface">Save look</button>
                  <button onClick={() => changeLook(POKZ_PRINT_LOOK)}
                    className="px-3 py-1.5 border border-border text-text-secondary text-xs cursor-pointer hover:border-accent">Back to saved</button>
                </div>
              </div>

              <div className="grid grid-cols-[110px_1fr] gap-2 items-center">
                {/* a SKU is one of the store products (Products tab): its id goes in the order code as T=<id> */}
                <label className="mono text-text-muted" htmlFor="sku-id">PRODUCT</label>
                <select id="sku-id" value={skuDraft} style={{ minWidth: 0, width: "100%" }}
                  onChange={(e) => { const p = PRODUCTS.find((x) => x.id === e.target.value); setSkuDraft(e.target.value); if (p && !skus.some((k) => k.sku === p.id)) setSkuName(p.name); }}
                  className="p-2 bg-surface-card border border-border text-text-primary text-sm focus:border-accent focus:outline-none cursor-pointer">
                  <option value="">{products3d.length ? "Pick a product…" : "No product uses the 3D Kustomizer yet"}</option>
                  {products3d.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} ({p.id}){skus.some((k) => k.sku === p.id) ? " · saved" : ""}</option>
                  ))}
                </select>
                <label className="mono text-text-muted" htmlFor="sku-name">BUTTON NAME</label>
                <input id="sku-name" value={skuName} onChange={(e) => setSkuName(e.target.value)} placeholder="Name on the button"
                  className="min-w-0 p-2 bg-surface-card border border-border text-text-primary text-sm focus:border-accent focus:outline-none" />
              </div>
              <label className="flex items-center gap-2 text-sm text-text-primary cursor-pointer">
                <input type="checkbox" checked={skuEnabled} onChange={(e) => setSkuEnabled(e.target.checked)} className="accent-[#FF5A1F]" />
                Enabled (shows on the live site)
              </label>
              <label className="flex items-center gap-2 text-sm text-text-primary cursor-pointer">
                <input type="checkbox" checked={shieldIncluded} onChange={(e) => setShieldIncluded(e.target.checked)} className="accent-[#FF5A1F]" />
                Shield included (else "Check with the Shield" shows SHIELD OPTIONAL)
              </label>
              <label className="flex items-center gap-2 text-sm text-text-primary cursor-pointer">
                <input type="checkbox" checked={knobsIncluded} onChange={(e) => setKnobsIncluded(e.target.checked)} className="accent-[#FF5A1F]" />
                Knobs included (else picking a knob shows KNOBS OPTIONAL)
              </label>
              <div className="grid grid-cols-[110px_1fr] gap-2 items-center">
                {/* the add-on products (Products tab): SHIELD OPTIONAL / KNOBS OPTIONAL link to their Etsy listing */}
                {([["shield-product", "SHIELD PRODUCT", shieldProduct, setShieldProduct], ["knobs-product", "KNOBS PRODUCT", knobsProduct, setKnobsProduct]] as const).map(([id, label, value, set]) => (
                  <Fragment key={id}>
                    <label className="mono text-text-muted" htmlFor={id}>{label}</label>
                    <select id={id} value={value} onChange={(e) => set(e.target.value)} style={{ minWidth: 0, width: "100%" }}
                      className="p-2 bg-surface-card border border-border text-text-primary text-xs focus:border-accent focus:outline-none cursor-pointer">
                      <option value="">No link</option>
                      {PRODUCTS.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.id}){p.etsyUrl ? "" : " · no Etsy link"}</option>)}
                    </select>
                  </Fragment>
                ))}
              </div>

              <div className="flex flex-wrap gap-2">
                {skus.some((k) => k.sku === skuDraft) && (
                  <button onClick={() => saveSku(skuDraft, false)} className="px-4 py-2 bg-accent text-surface font-medium cursor-pointer hover:bg-accent-hover">Update {skuDraft}</button>
                )}
                <button onClick={() => saveSku(skuDraft, true)} className="px-4 py-2 border border-accent text-accent cursor-pointer hover:bg-accent hover:text-surface">New SKU</button>
                {skuId && <button onClick={deleteSku} className="px-4 py-2 border border-border text-text-secondary cursor-pointer hover:border-red-400 hover:text-red-400">Delete {skuId}</button>}
              </div>
              {!products3d.length && <p className="text-xs text-accent">Turn on "3D Kustomizer" on a product in the Products tab first.</p>}
              {skuId && (
                <p className="text-[11px] text-text-muted break-all">Direct link: <span className="font-mono text-text-secondary select-all">https://store.kumodot.art/#/kustomize?sku={skuId}</span>
                  <br />Pads only: <span className="font-mono text-text-secondary select-all">https://store.kumodot.art/#/kustomize?sku={skuId}&amp;mode=pads</span>
                  <br />Knobs &amp; lever: <span className="font-mono text-text-secondary select-all">https://store.kumodot.art/#/kustomize?sku={skuId}&amp;mode=knobs</span></p>
              )}
              <p className="text-[11px] text-text-muted">Saves the colors you see, the locks and the parts that show for this product into src/data/pokzModels.ts. Publish from the Studio to put it live.</p>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
