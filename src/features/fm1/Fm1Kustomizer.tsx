import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { colorsStore } from "@/data/colorsStore.ts";
import { SITE } from "@/config/site.ts";
import { offeredColors } from "@/data/colorAvailability.ts";
import { hasCap, KNOBS_OFF, knobOn } from "@/data/knobAvailability.ts";
import { EXTRA_KNOBS } from "@/data/fm1Knobs.ts";
import { NotifyModal } from "@/components/ui/NotifyModal.tsx";
import { OrderCopiedModal } from "@/components/ui/OrderCopiedModal.tsx";
import { exportFm1Image } from "./fm1Image.ts";
import { KnobRender, preloadKnobRenders } from "./KnobRender.tsx";
import { firmwareById } from "@/data/firmwares.ts";
import { FM1_FEATURES, FM1_PUBLIC_VIEW } from "@/data/fm1Features.ts";
import { KnobStats } from "./KnobStats.tsx";
import { RadialColorMenu } from "./RadialColorMenu.tsx";
import { SwipePicker } from "@/components/ui/SwipePicker.tsx";
import { GlitchSwap } from "@/components/ui/GlitchSwap.tsx";
import { Confetti } from "@/components/ui/Confetti.tsx";
import { playApplause, playFanfare } from "@/components/ui/celebrationSounds.ts";
import { CritterWalker } from "@/components/ui/CritterWalker.tsx";
import { clearUnlocked, hashCode, isUnlocked, loadUnlocked, storeUnlocked, unlockKey } from "./themeLock.ts";
import { SaveThemeModal } from "@/components/ui/SaveThemeModal.tsx";
import { ConfirmModal } from "@/components/ui/ConfirmModal.tsx";
import { KUSTOMIZER_PRODUCTS } from "@/data/kustomizerProducts.ts";
import {
  bezelId, decodeFm1, encodeFm1, FIRMWARES, GROUPS, NO_BEZEL, SLOTS, SLOT_NAME, variantOk,
  type Fm1Build, type Knob, type Slot,
} from "./fm1Code.ts";
import { ThemeFilmstrip } from "@/components/ui/ThemeFilmstrip.tsx";
import { Fm1Thumb } from "./Fm1Thumb.tsx";
import { Fm1TopView } from "./Fm1TopView.tsx";
import { Fm1Scene, type Pick as ScenePick } from "./fm1Scene.ts";
import {
  FACTORY_COLORS, FIXED_THEMES, FM1_VERSION, KNOB_SPECS, loadSaved, storeSaved, type FactoryId,
} from "./fm1Data.ts";

type Target =
  | { k: "fp"; part: "body" | "accent" | "side" | "bezel" | "logo" }
  | { k: "group"; g: "L" | "R"; part: "body" | "cap" }
  | { k: "knob"; slot: Slot; part: "body" | "cap" };

const GLB = `${import.meta.env.BASE_URL}models/FM1_Kz_site_v0.92.glb`;
// optional: a file with a few new or replaced parts, only used if it exists (see Fm1Scene.mergeOverrides)
const GLB_OVERRIDES = `${import.meta.env.BASE_URL}models/FM1_Kz_overrides.glb`;
const cloneBuild = (b: Fm1Build): Fm1Build => JSON.parse(JSON.stringify(b));

type FpPartName = "body" | "accent" | "side" | "bezel" | "logo";
/** The features in use right now. Unlocking themes works like a collection: each secret theme the buyer unlocked opens
 *  what that theme has, and nothing else.
 *    sides color: open if an unlocked theme has its own sides color
 *    logo color:  open if an unlocked theme has its own firmware logo color
 *    bezels:      the basic bezel plus the badge bezel of each unlocked theme (SLOOP + JIANT unlocked: Basic, SLOOP, JIANT)
 *  Set at the top of every render and before loading a build, so the helpers below always see the current value. */
type Feat = { sides: boolean; badge: boolean; logo: boolean };
const BASE_FEAT: Feat = { ...FM1_FEATURES, logo: FM1_FEATURES.badge };
let FEAT: Feat = BASE_FEAT;
const featFor = (perks: boolean, got: Partial<Feat> = {}): Feat =>
  FM1_PUBLIC_VIEW && perks ? { sides: !!got.sides, badge: !!got.badge, logo: !!got.logo } : BASE_FEAT;
/** A part that is turned off in FM1_FEATURES hands its clicks to the part that now drives it. */
/** The four knob models, in the order the arrows go through them. */
const MODELS: { st: string; h: "short" | "long" }[] = [
  { st: "classic", h: "short" }, { st: "classic", h: "long" }, { st: "groove", h: "short" }, { st: "groove", h: "long" },
  ...EXTRA_KNOBS.map((k) => ({ st: k.style, h: k.height })),   // models added in the Studio
];
const effPartBase = (p: FpPartName): FpPartName => (!FEAT.sides && p === "side" ? "body" : !FEAT.logo && p === "logo" ? "accent" : p);
/** The materials a faceplate part controls (for the highlight and the hover glow). */
const fpMats = (p: FpPartName, sideFollows: boolean) =>
  p === "body" ? ["mat_faceplate_body", ...(sideFollows ? ["mat_faceplate_side"] : [])]
    : p === "accent" ? (FEAT.badge ? ["mat_faceplate_accent", "mat_faceplate_accent_labels"] : ["mat_faceplate_accent", "mat_faceplate_accent_labels", "mat_bezel_simple", "mat_bezel_ext"])
    : p === "side" ? ["mat_faceplate_side"] : p === "logo" ? ["mat_bezel_logo"] : ["mat_bezel_simple", "mat_bezel_ext"];
/** Features that are off are fixed in the build, so nothing hidden can reach the code. */
const norm = (b: Fm1Build): Fm1Build => {
  if (!FEAT.sides) b.side = null;
  if (!FEAT.badge && !FEAT.logo) { b.badge = null; b.logo = null; }   // the bezel color (or its deletion) stays as it is
  return b;
};

/** A fixed theme has a sides color of its own, and the public editor does not offer sides yet: its faceplate cannot be edited,
 *  unless the faceplate becomes one plain color (sides follow it). The badge, logo and bezel stay as the theme has them and are printed with it. */
const isLocked = (b: Fm1Build) => !FEAT.sides && b.side !== null && b.side !== b.body;

const UNLOCK_TIP = "Follow @kumodotdesign on Instagram for a chance to unlock exclusive themes!";
const UNLOCK_TIP_NODE = (
  <>Follow <a href="https://www.instagram.com/kumodotdesign/" target="_blank" rel="noopener noreferrer"
    className="font-semibold text-[#E2450F] underline hover:text-[#0D0D0C]">@kumodotdesign</a> on Instagram for a chance to unlock exclusive themes!</>
);

/** Themes the public site shows: enabled, and either open or unlocked in this browser. The Studio shows all of them. */
const themeVisible = (t: (typeof FIXED_THEMES)[number], unlocked: string[]) =>
  !FM1_PUBLIC_VIEW || (t.enabled && (!t.lock || isUnlocked(unlocked, t.id, t.lock)));

/** A view-only theme is shown as it is: no edits, and it unlocks nothing (the Studio still edits it, to design themes). */
const isViewOnly = (id: string) => FM1_PUBLIC_VIEW && !!FIXED_THEMES.find((t) => t.id === id)?.viewOnly;
const VIEW_ONLY_TIP = "This theme is view only: it comes exactly as shown. Copy its code to order it.";

export function Fm1Kustomizer({ mode }: { mode: "case" | "knobs" }) {
  const info = KUSTOMIZER_PRODUCTS.find((p) => p.kind === (mode === "case" ? "fm1-case" : "fm1-knobs"))!;
  const allColors = colorsStore.getColors();
  // what the tray offers (see src/data/colorAvailability.ts): the case and the knobs have their own palettes
  const caseColors = offeredColors("fm1-case", allColors);
  const knobColors = offeredColors("fm1-knobs", allColors);
  const hex = (id: string) => allColors.find((c) => c.id === id)?.hex ?? "#888888";   // any color still draws, even if no longer offered
  const isT = (id: string) => !!allColors.find((c) => c.id === id)?.translucent;      // translucent filament: striped swatch, see-through in 3D

  const [unlocked, setUnlocked] = useState<string[]>(loadUnlocked);
  // perks: the buyer is on a theme they unlocked (or on their own build after unlocking one): all edits are open
  const themes = FIXED_THEMES.filter((t) => themeVisible(t, unlocked));
  const first = themes[0] ?? FIXED_THEMES[0];
  const [perks, setPerks] = useState(() => !!first.lock && !first.viewOnly);
  // what this buyer has collected from the secret themes they unlocked (the Studio offers everything)
  const collected = (extra?: (typeof FIXED_THEMES)[number]) => {
    const got = FIXED_THEMES.filter((t) => t.enabled && t.lock && !t.viewOnly && (isUnlocked(unlocked, t.id, t.lock) || t === extra));
    return {
      badges: [...new Set(got.filter((t) => t.build.badge).map((t) => t.build.badge!))],
      sides: got.some((t) => t.build.side !== null && t.build.side !== t.build.body),
      logo: got.some((t) => t.build.logo !== null),
    };
  };
  const col = collected();
  const unlockedBadges = FM1_PUBLIC_VIEW ? col.badges : [...FIRMWARES];
  FEAT = featFor(perks, { sides: col.sides, badge: col.badges.length > 0, logo: col.logo });
  const start = (): Fm1Build => ({ ...cloneBuild(first.build), mode });   // a fixed theme shows everything it has
  const [build, setBuild] = useState<Fm1Build>(start);
  const [factory, setFactory] = useState<FactoryId>("beige1");
  // knobs-only has no faceplate: start on the left knob group so a color click does something
  const [target, setTarget] = useState<Target>(mode === "case" ? { k: "fp", part: "body" } : { k: "group", g: "L", part: "body" });
  const [selKnob, setSelKnob] = useState<Slot | null>(null);
  const [themeId, setThemeId] = useState<string>(first.id);
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [unlockIn, setUnlockIn] = useState("");
  const [unlockMsg, setUnlockMsg] = useState("");
  const [justUnlocked, setJustUnlocked] = useState<string | null>(null);   // its strip name plays "UNLOCKED !!!"
  const [party, setParty] = useState(0);
  const [capTune, setCapTune] = useState<Record<string, number>>({});
  const [critterSay, setCritterSay] = useState(false);   // the critter on the unlock button says the Instagram tip
  // the bubble stays while the mouse is on the button OR on the bubble (so its link can be clicked); a short grace on leave
  const talkOff = useRef(0);
  const talkHover = (on: boolean) => {
    clearTimeout(talkOff.current);
    if (on) setCritterSay(true);
    else talkOff.current = window.setTimeout(() => setCritterSay(false), 350);
  };
  // now and then it says it on its own too (phones have no hover): a few seconds, every half minute
  useEffect(() => {
    if (unlockOpen) return;
    // same timer as the hover grace: pointing at the bubble keeps it open
    const talk = () => { setCritterSay(true); clearTimeout(talkOff.current); talkOff.current = window.setTimeout(() => setCritterSay(false), 5000); };
    const first = window.setTimeout(talk, 6000);
    const every = window.setInterval(talk, 30000);
    return () => { clearTimeout(first); clearTimeout(talkOff.current); clearInterval(every); };
  }, [unlockOpen]);   // Studio: cap heights being tuned, not saved yet   // > 0: confetti playing (the number restarts it)
  const [saved, setSaved] = useState(loadSaved);
  const [codeIn, setCodeIn] = useState("");
  const [msg, setMsg] = useState("");
  const [waitOpen, setWaitOpen] = useState(false);
  const [pendingTheme, setPendingTheme] = useState<string | null>(null);
  const [specsOpen, setSpecsOpen] = useState(false);   // phone: knob specs are folded away ("curtain") by default
  const [kitUp, setKitUp] = useState(false);   // "hide faceplate": the case slides up to show the bare device (view only)
  const [facOpen, setFacOpen] = useState(false);   // the device-color drawer over the 3D view
  const facRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!facOpen) return;
    const down = (e: PointerEvent) => { if (!facRef.current?.contains(e.target as Node)) setFacOpen(false); };
    window.addEventListener("pointerdown", down, true);
    return () => window.removeEventListener("pointerdown", down, true);
  }, [facOpen]);
  // bezel and accent are one color ("Accent + Bezel") until the buyer unlinks them; unlinked, each has its own color
  const [forceSplit, setForceSplit] = useState(false);
  const split = forceSplit || bezelId(build) !== build.accent;
  const effPart = (p: FpPartName): FpPartName => effPartBase(!split && p === "bezel" ? "accent" : p);
  const setLink = (on: boolean) => { setForceSplit(!on); edit((b) => { b.bezel = on ? null : b.bezel === NO_BEZEL ? NO_BEZEL : b.accent; }); };
  const [allKnobs, setAllKnobs] = useState(false);   // "Affect all" is a mode: while on, every model / color change goes to all 8 knobs (each keeps its other settings)
  const [naming, setNaming] = useState(false);
  // the buyer tried to edit a part that is not editable yet (sides color, firmware badge): a notice over the 3D view, it goes away by itself
  const [soonAsk, setSoonAsk] = useState<{ text: string } | null>(null);
  const [hist, setHist] = useState<{ b: Fm1Build; id: string }[]>([]);   // undo stack: the builds before each change
  const [updating, setUpdating] = useState(false);
  const [origin, setOrigin] = useState<string | null>(null);   // the saved theme the buyer is editing, if any
  // color menu docked on the 3D view, opened by tapping a part (3D or 2D view)
  const [radial, setRadial] = useState(false);
  // every way into a customization (3D, 2D top view, part buttons) opens the color menu here: it also brings the editor to the top
  const openRadial = () => { if (isViewOnly(themeIdRef.current)) return; setRadial(true); toEditor(); };
  const [thanks, setThanks] = useState(false);
  const [copyOk, setCopyOk] = useState(true);
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<HTMLDivElement>(null);   // the 3D + controls block: a click on the 3D brings it to the top, like picking a theme
  const toEditor = () => {
    const el = editor.current; if (!el) return;
    const top = el.getBoundingClientRect().top;
    if (Math.abs(top - 76) > 12) window.setTimeout(() => el.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  };
  const scene = useRef<Fm1Scene | null>(null);
  type Hover = { names: string[]; slot?: Slot; fp?: "body" | "accent" | "side" | "bezel" | "logo"; part?: "body" | "cap"; group?: { g: "L" | "R"; part: "body" | "cap" } };
  const [hover, setHover] = useState<Hover | null>(null);
  const buildRef = useRef(build);
  buildRef.current = build;
  const themeIdRef = useRef(themeId); themeIdRef.current = themeId;

  // the code is the build; derived, never stored
  const code = useMemo(() => encodeFm1(build), [build]);
  const fac = FACTORY_COLORS.find((f) => f.id === factory)!;

  useEffect(() => {
    const s = new Fm1Scene(host.current!);
    scene.current = s;
    s.colorOf = { hex, translucent: isT };
    const fpNames = (part: FpPartName) => fpMats(effPart(part), buildRef.current.side === null);
    s.onPick = (p: ScenePick | null) => {
      if (!p) return clearSel();
      if (p.k === "knob") pickKnob(p.slot, p.part);
      else pickFp(p.part);
      openRadial();
    };
    s.onHover = (p: ScenePick | null) => {
      if (!p) return setHover(null);
      if (p.k === "knob") return setHover({ names: [`mat_knob_${p.slot}_${p.part}`], slot: p.slot, part: p.part });
      setHover({ names: fpNames(p.part), fp: p.part });
    };
    s.load(GLB, GLB_OVERRIDES).then(() => { s.apply(buildRef.current, fac); }).catch(() => setMsg("Could not load the 3D model."));
    return () => { s.dispose(); scene.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // hovering a color in the menu shows it on the part (3D and 2D) without committing; only a click keeps it
  const [preview, setPreview] = useState<string | null>(null);
  const shown = useMemo(() => {
    if (!preview) return build;
    const b = cloneBuild(build);
    paint(b, preview);
    return b;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview, build, target]);
  useEffect(() => { scene.current?.apply(shown, fac); }, [shown, fac]);

  // pulse the part being edited in the 3D view
  const hlNames = useMemo(() => {
    if (target.k === "fp") {
      return fpMats(effPart(target.part), build.side === null);
    }
    const slots = target.k === "group" ? GROUPS[target.g] : [target.slot];
    return slots.map((s) => `mat_knob_${s}_${target.part}`);
  }, [target, build.side]);
  // name of the part being customized, shown in a corner of the 3D view
  const fpName: Record<FpPartName, string> = { body: "FACEPLATE", accent: FEAT.badge ? "ACCENT COLOR" : "ACCENT + BEZEL", side: "SIDES", bezel: "BEZEL", logo: "FIRMWARE LOGO" };
  const targetLabel = useMemo(() => {
    if (target.k === "fp") return fpName[effPart(target.part)];
    const which = target.part === "body" ? "BODY" : "CAP";
    if (target.k === "group") return `KNOBS ${GROUPS[target.g].map((s) => SLOT_NAME[s]).join(" ")} · ${target.part === "body" ? "BODIES" : "CAPS"}`;
    return `KNOB ${SLOT_NAME[target.slot]} · ${which}`;
  }, [target]);
  const partLabel = useMemo(() => {
    if (hover?.group) return `KNOBS ${GROUPS[hover.group.g].map((x) => SLOT_NAME[x]).join(" ")} · ${hover.group.part === "body" ? "BODIES" : "CAPS"}`;
    if (hover?.fp) return fpName[effPart(hover.fp)];
    if (hover?.slot) return `KNOB ${SLOT_NAME[hover.slot]}${hover.part ? ` · ${hover.part === "body" ? "BODY" : "CAP"}` : ""}`;
    return targetLabel;
  }, [targetLabel, hover]);
  useEffect(() => { scene.current?.setKitLifted(kitUp); }, [kitUp]);
  const prevTheme = useRef(themeId);
  useEffect(() => {   // picking another theme: the new case drops onto the device
    if (themeId && themeId !== prevTheme.current && mode === "case") scene.current?.dropIn();   // knobs-only: no faceplate to drop in
    prevTheme.current = themeId;
  }, [themeId]);
  useEffect(() => { setKitUp(false); }, [build, mode]);   // touching the case (a theme, a color, a part) brings it back
  useEffect(() => { scene.current?.setHover(hover?.names ?? []); }, [hover]);
  useEffect(() => { scene.current?.highlight(hlNames); }, [hlNames]);
  // the notice goes away by itself
  useEffect(() => {
    if (!soonAsk) return;
    const t = window.setTimeout(() => setSoonAsk(null), 3500);
    return () => window.clearTimeout(t);
  }, [soonAsk]);
  useEffect(() => { preloadKnobRenders(); }, []);
  // Studio only: hooks for the demo mode (fake cursor + scripted clicks)
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __fm1Demo?: unknown }).__fm1Demo = { scene: scene.current, slots: SLOTS, pickKnob, pickFp, openRadial, clearSel };
  });
  useEffect(() => { if (!selKnob) setAllKnobs(false); }, [selKnob]);
  // Ctrl/Cmd + Z = undo; left / right arrows = previous / next knob model (not while typing in a field)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && selKnob) {
        e.preventDefault(); stepModel(e.key === "ArrowRight" ? 1 : -1); return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== "z") return;
      e.preventDefault(); undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });


  function pickFp(raw: FpPartName) {
    if (isViewOnly(themeIdRef.current)) return setSoonAsk({ text: VIEW_ONLY_TIP });
    const cur = buildRef.current;
    const part = effPart(raw);
    let note: string | null = null;
    if (isLocked(cur)) {
      // a theme with its own sides color: touching the faceplate copies the faceplate color onto the sides (they follow it from now on)
      const b = cloneBuild(cur); b.side = null;
      setHist((h) => [...h.slice(-49), { b: cloneBuild(cur), id: themeIdRef.current }]);
      setBuild(b); setThemeId("");
      note = "The sides now follow the faceplate color.";
    }
    // a part that is still locked (sides color, logo color) quietly hands the click to the part that drives it: no hint
    // that it can be unlocked, finding that out is part of the unlock game
    if (note) setSoonAsk({ text: note });
    setSelKnob(null); setTarget({ k: "fp", part }); scene.current?.focus("faceplate"); }
  function pickFaceplate() { pickFp("body"); }
  function pickKnob(s: Slot, part: "body" | "cap" = "body") {
    if (isViewOnly(themeIdRef.current)) return setSoonAsk({ text: VIEW_ONLY_TIP });
    const k = build.knobs[s];
    if (part === "cap" && !hasCap(k.style, k.height)) part = "body";   // a model that takes no cap
    setSelKnob(s); setTarget({ k: "knob", slot: s, part }); scene.current?.focus(s);
  }
  function clearSel() { setAllKnobs(false); setRadial(false); setSelKnob(null); scene.current?.focus(null); scene.current?.clearHighlight(); }

  const snap = () => setHist((h) => [...h.slice(-49), { b: cloneBuild(build), id: themeId }]);
  const undo = () => {
    const l = hist[hist.length - 1];
    if (!l) return;
    setBuild(l.b); setThemeId(l.id); setHist(hist.slice(0, -1)); setSoonAsk(null);
  };
  // Everything the editor offers is editable. The parts it does not offer (sides color, firmware badge, logo color until a
  // secret theme unlocks them) stay as the theme has them, without saying they could be unlocked (see pickFp).
  const edit = (fn: (b: Fm1Build) => void) => {
    if (isViewOnly(themeId)) return setSoonAsk({ text: VIEW_ONLY_TIP });
    const b = cloneBuild(build); fn(b);
    snap(); setBuild(b); setThemeId(""); setSoonAsk(null); };
  // paints the selected part (what `target` points at) with a color, on the build it is given
  function paint(b: Fm1Build, id: string) {
    if (target.k === "fp") {
      if (target.part === "bezel") b.bezel = id;
      else if (target.part === "logo") b.logo = id;
      else if (target.part === "side") b.side = id;
      else {
        b[target.part] = id;
        if (target.part === "body" && !FEAT.sides) b.side = null;
        // linked ("Accent + Bezel"): the bezel follows the new accent, even when the theme had a bezel color of its own
        if (target.part === "accent" && !split && b.bezel !== NO_BEZEL) b.bezel = null;
      }
    } else if (target.k === "group") {
      GROUPS[target.g].forEach((s) => { b.knobs[s][target.part] = id; });
    } else if (allKnobs) SLOTS.forEach((x) => { b.knobs[x][target.part] = id; });
    else b.knobs[target.slot][target.part] = id;
  }
  const setColor = (id: string) => { setPreview(null); edit((b) => paint(b, id)); };
  // "Affect all" only arms the mode: the NEXT model or color change goes to all 8 knobs (nothing is copied on check)
  const toggleAll = (on: boolean) => setAllKnobs(on && !!selKnob);
  const setVariant = (slot: Slot, patch: Partial<Pick<Knob, "style" | "height">>) => edit((b) => {
    const apply = (x: Slot) => {
      const k = { ...b.knobs[x], ...patch };
      if (!variantOk(k.style, k.height)) k.height = "short";
      b.knobs[x] = k;
    };
    if (allKnobs) SLOTS.forEach(apply); else apply(slot);
  });
  // the arrows over the knob picture: previous / next model for the selected knob (same as picking it, wraps around)
  const stepModel = (d: number) => {
    if (!selKnob) return;
    const k = build.knobs[selKnob];
    // out-of-stock models are skipped on the public site (the Studio still offers every model, to design themes)
    const list = FM1_PUBLIC_VIEW ? MODELS.filter((m) => knobOn(m.st, m.h)) : [...MODELS];
    if (list.length === 0) return;
    const at = list.findIndex((m) => m.st === k.style && m.h === k.height);
    const n = at < 0 ? (d > 0 ? list[0] : list[list.length - 1]) : list[(at + d + list.length) % list.length];
    setVariant(selKnob, { style: n.st, height: n.h });
  };

  const loadBuild = (b: Fm1Build, id: string, note?: string) => {
    // a locked (secret) theme opens every edit; another ready theme closes them; a saved build or a pasted code keeps
    // them open for a buyer who has unlocked a theme
    const fixed = FIXED_THEMES.find((t) => t.id === id);
    const p = fixed ? !!fixed.lock && !fixed.viewOnly : FIXED_THEMES.some((t) => t.lock && !t.viewOnly && isUnlocked(unlocked, t.id, t.lock));
    const c = collected(fixed?.lock && !fixed.viewOnly ? fixed : undefined);   // a theme unlocked this very moment counts already
    setPerks(p); FEAT = featFor(p, { sides: c.sides, badge: c.badges.length > 0, logo: c.logo });
    const isFixed = FIXED_THEMES.some((t) => t.id === id);
    const nb = isFixed ? { ...cloneBuild(b), mode } : norm({ ...cloneBuild(b), mode });
    // a pasted code or saved build only keeps the exclusive parts this buyer has collected (the unlocked themes stored in this
    // browser): anything else falls back to the basic part, with a note. Another buyer's shared code unlocks nothing.
    let removed = false;
    if (!isFixed && FM1_PUBLIC_VIEW) {
      if (nb.side !== null && nb.side !== nb.body && !c.sides) { nb.side = null; removed = true; }
      if (nb.badge !== null && !c.badges.includes(nb.badge)) { nb.badge = null; nb.logo = null; removed = true; }
      if (nb.logo !== null && !c.logo) { nb.logo = null; removed = true; }
    }
    snap(); setSoonAsk(removed ? { text: note ?? "Exclusive parts you have not unlocked were swapped for the basic ones." } : null); setForceSplit(false); setOrigin(saved.some((x) => x.id === id) ? id : null); setBuild(nb); setThemeId(id); setSelKnob(null); scene.current?.focus(null); scene.current?.clearHighlight(); };
  const applyTheme = (id: string) => {
    const t = FIXED_THEMES.find((x) => x.id === id);
    if (t) return loadBuild(t.build, id);
    const sv = saved.find((x) => x.id === id);
    if (sv) { try { loadBuild(decodeFm1(sv.code), id); } catch { /* bad saved code */ } }
  };
  const tryUnlock = async () => {
    const code = unlockIn.trim();
    if (!code) return;
    let h = "";
    try { h = await hashCode(code); } catch { setUnlockMsg("Unlock codes need a secure (https) page."); return; }
    const t = FIXED_THEMES.find((x) => x.enabled && x.lock === h);
    if (!t) { setUnlockMsg("That code does not unlock anything. Check it and try again."); return; }
    const k = unlockKey(t.id, h);
    const ids = unlocked.includes(k) ? unlocked : [...unlocked, k];
    setUnlocked(ids); storeUnlocked(ids);
    setUnlockIn(""); setUnlockOpen(false);
    setUnlockMsg(`Unlocked: ${t.name}`);
    loadBuild(t.build, t.id);
    setParty((p) => p + 1);
    setJustUnlocked(t.id);
    window.setTimeout(() => setJustUnlocked(null), 6000);
    playFanfare();
    playApplause(3.2, 0.7);   // the crowd joins in on the last chord (started now: browsers only allow sound right after a click)
  };
  const applyCode = () => {
    try {
      const b = decodeFm1(codeIn);
      // the code of a view-only theme opens that theme (still view only), not an editable copy of it
      // the code of a ready theme: an open or unlocked one opens as that theme (a view-only one stays view only); a secret one
      // the buyer has not unlocked loads without its exclusive parts and points to the unlock code
      const same = FM1_PUBLIC_VIEW ? FIXED_THEMES.find((t) => t.enabled && encodeFm1(t.build) === encodeFm1({ ...b, mode: t.build.mode })) : undefined;
      if (same && themeVisible(same, unlocked)) loadBuild(same.build, same.id);
      else loadBuild(b, "", same ? "This is an exclusive theme. Type its unlock code to get all of its parts." : undefined);
      setMsg(""); setCodeIn("");
    }
    catch (e) { setMsg((e as Error).message); }
  };
  const nextName = () => `Custom ${Math.max(0, ...saved.map((t) => Number(/^Custom (\d+)$/.exec(t.name)?.[1] ?? 0))) + 1}`;
  const saveCustom = (name = nextName()) => {
    const id = "c" + Date.now();
    const list = [...saved, { id, name, code }];
    setSaved(list); storeSaved(list);
    return id;
  };
  // the buyer's own, unsaved customization shows up as an extra card in the strip ("Not saved")
  const isDraft = themeId === "" && !saved.some((x) => x.code === code);
  const editingSaved = isDraft && origin && saved.some((x) => x.id === origin) ? origin : null;   // shows "Update?" on that card
  const updateSaved = (id: string) => { const list = saved.map((x) => (x.id === id ? { ...x, code } : x)); setSaved(list); storeSaved(list); setThemeId(id); setOrigin(id); };
  const copy = async () => {
    let ok = false;
    try { await navigator.clipboard.writeText(code); ok = true; } catch { /* blocked: the dialog shows the code */ }
    setCopyOk(ok);
    setThanks(true);   // always open the dialog, it shows the code for a manual copy
  };
  const saveImage = async () => {
    const snap = scene.current?.snapshot();
    if (!snap) return;
    await exportFm1Image({ build, hex, factory: fac, snapshot: snap, code });
  };

  const groupVal = (g: "L" | "R", part: "body" | "cap") => {
    const ids = GROUPS[g].map((s) => build.knobs[s][part]);
    return ids.every((i) => i === ids[0]) ? ids[0] : null; // null = mixed
  };
  const isTarget = (t: Target) => JSON.stringify(t) === JSON.stringify(target);
  const curId = target.k === "fp" ? (target.part === "bezel" ? bezelId(build) : target.part === "side" ? build.side ?? build.body : target.part === "logo" ? build.logo : build[target.part])
    : target.k === "group" ? groupVal(target.g, target.part)
    : build.knobs[target.slot][target.part];

  const sel = selKnob ? shown.knobs[selKnob] : null;
  const live = info.launched;
  const waitBlurb = `The FM1_Kz cases and knobs are almost here. Join the list and get ${SITE.waitlist.discountPercent}% off at launch, we will email you when the listing goes live.`;

  // an untouched theme carries parts the public editor does not offer (sides color, firmware badge): the note is only for that. Once the
  // buyer changes anything (themeId is cleared) the design is theirs and fully editable, so the note never comes back. The bezel color is editable.
  // A sides color equal to the faceplate is no special part (the sides just look like the faceplate), and parts the buyer has
  // already collected by unlocking themes are theirs: the note is only for what this buyer cannot edit.
  const hasExclusive = themeId !== "" && ((build.side !== null && build.side !== build.body && !FEAT.sides) || ((build.badge !== null || build.logo !== null) && !FEAT.badge && !FEAT.logo));

  // Faceplate / Accent + Bezel buttons. Only a chain between Accent and Bezel: linked it is whole and gray, on hover it turns red and
  // broken, a click cuts it. Cut it stays in the same place, broken and gray; on hover it turns red and whole, a click joins them again.
  const viewOnly = isViewOnly(themeId);
  const viewOnlyNote = (
    <p className="border-l-2 border-accent pl-3 text-xs font-medium text-accent">
      <span className="font-bold mr-1.5">VIEW ONLY</span>This theme comes exactly as shown. Copy its code below to order it.
    </p>
  );
  const exclusiveNote = (
    <p className="border-l-2 border-accent pl-3 text-xs font-medium text-accent">
      This theme includes exclusive parts that are not open for customization yet. You can order it as it is; changing anything removes them.
    </p>
  );
  const renderFpButtons = () => {
    const on = (part: FpPartName) => target.k === "fp" && effPart(target.part) === part;
    const pick = (part: FpPartName) => { pickFp(part); openRadial(); };
    const dot = (id: string) => <span className="w-4 h-4 rounded-full border border-white/40" style={{ background: hex(id) }} />;
    const svg = (children: ReactNode) => <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
    const chain = svg(<><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" /></>);
    const broken = svg(<><path d="m18.84 12.25 1.72-1.71a5 5 0 0 0-.12-7.07 5 5 0 0 0-6.95 0l-1.72 1.71" /><path d="m5.17 11.75-1.71 1.71a5 5 0 0 0 .12 7.07 5 5 0 0 0 6.95 0l1.71-1.71" /><path d="M8 2v3M2 8h3M16 19v3M19 16h3" /></>);
    const base = "inline-flex items-center gap-2 px-2 sm:px-3 min-h-8 sm:min-h-9 text-[11px] sm:text-xs cursor-pointer";
    const border = (sel: boolean) => (sel ? "border-accent text-accent" : "border-border-light text-text-primary hover:border-accent");
    return (
      <>
        <button onClick={() => pick("body")} className={`${base} border ${border(on("body"))}`}>{dot(shown.body)}Faceplate</button>
        {!split ? (
          <div className={`inline-flex items-stretch border ${border(on("accent"))}`}>
            <button onClick={() => pick("accent")} className={`${base} pr-2`}>{dot(shown.accent)}Accent</button>
            <button onClick={() => setLink(false)} title="Unlink: give the bezel its own color" aria-label="Unlink bezel from accent"
              className="group/cut w-7 flex items-center justify-center text-text-muted hover:text-red-500 cursor-pointer">
              <span className="group-hover/cut:hidden">{chain}</span><span className="hidden group-hover/cut:block">{broken}</span>
            </button>
            <button onClick={() => pick("accent")} className={`${base} pl-2`}>Bezel</button>
          </div>
        ) : (
          <>
            <button onClick={() => pick("accent")} className={`${base} border ${border(on("accent"))}`}>{dot(shown.accent)}Accent</button>
            <button onClick={() => setLink(true)} title="Link: the bezel follows the accent again" aria-label="Link bezel to accent"
              className="group/cut w-7 min-h-9 flex items-center justify-center text-text-muted hover:text-red-500 cursor-pointer">
              <span className="group-hover/cut:hidden">{broken}</span>
              <span className="hidden group-hover/cut:block">{chain}</span>
            </button>
            <button onClick={() => pick("bezel")} className={`${base} border ${border(on("bezel"))}`}>{dot(bezelId(shown))}Bezel</button>
          </>
        )}
      </>
    );
  };

  // knob models this build uses that are out of stock (names for the note above the order buttons)
  const offUsed = [...new Set(SLOTS.map((s) => `${build.knobs[s].style}_${build.knobs[s].height}`).filter((v) => KNOBS_OFF.includes(v)))]
    .map((v) => KNOB_SPECS[v]?.name ?? v);
  // unlock box for secret themes: next to the theme strip title
  const unlockUi = (
    <div className="flex flex-col items-end">
      {!unlockOpen ? (
        <span className="relative inline-block mt-6">
        <CritterWalker say={critterSay ? UNLOCK_TIP_NODE : null} onBubbleHover={(on) => talkHover(on)} />
        <button onClick={() => { setUnlockOpen(true); setUnlockMsg(""); setCritterSay(false); }}
          onMouseEnter={() => talkHover(true)} onMouseLeave={() => talkHover(false)}
          onFocus={() => talkHover(true)} onBlur={() => talkHover(false)}
          aria-description={UNLOCK_TIP}
          className="mono text-[11px] px-3 min-h-8 border border-accent/60 !text-accent hover:bg-accent hover:!text-[#0D0D0C] transition-colors cursor-pointer">
          Have a theme unlock code?
        </button>
        </span>
      ) : (
        <div className="flex gap-1.5">
          <input value={unlockIn} onChange={(e) => setUnlockIn(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void tryUnlock(); }}
            placeholder="Unlock code" autoFocus
            className="w-36 sm:w-48 px-2 min-h-8 bg-surface border border-border text-xs font-mono uppercase text-text-primary focus:outline-none focus:border-accent" />
          <button onClick={() => void tryUnlock()} disabled={!unlockIn.trim()} className="mono text-[11px] px-3 min-h-8 bg-accent text-[#0f0f0f] font-semibold cursor-pointer disabled:opacity-40">Unlock</button>
          <button onClick={() => { setUnlockOpen(false); setUnlockIn(""); }} aria-label="Close" className="px-2 min-h-8 text-xs border border-border cursor-pointer">×</button>
        </div>
      )}
      {unlockMsg && <p className={`text-[11px] mt-1 ${unlockMsg.startsWith("Unlocked") ? "text-accent" : "text-red-400"}`}>{unlockMsg}</p>}
    </div>
  );
  const codePanel = (
    <>
    <section className="mt-4 rounded-xl border border-border bg-surface-card p-4 space-y-3">
      <div>
        <div className="flex flex-wrap gap-2">
          <button onClick={copy} className="px-6 py-2 text-sm rounded-lg bg-accent text-[#0f0f0f] font-semibold cursor-pointer min-h-11">Finish</button>
          {live && info.etsyUrl && (
            <a href={info.etsyUrl} target="_blank" rel="noreferrer" className="px-3 py-2 text-sm rounded-lg bg-accent text-[#0f0f0f] font-semibold min-h-11 inline-flex items-center">Buy on Etsy ↗</a>
          )}
        </div>
      </div>
      <div className="flex gap-2">
        <input value={codeIn} onChange={(e) => setCodeIn(e.target.value)} placeholder="Have a Theme Code? Paste it here"
          className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-surface border border-border text-sm text-text-primary focus:outline-none focus:border-accent" />
        <button onClick={applyCode} disabled={!codeIn.trim()} className="px-3 py-2 text-sm rounded-lg border border-border cursor-pointer min-h-11 disabled:opacity-40">Load</button>
      </div>
      {msg && <p className="text-xs text-red-400">{msg}</p>}
      {offUsed.length > 0 && (
        <p className="text-xs text-amber-300 border border-amber-400/40 bg-amber-400/10 px-3 py-2">
          Out of stock right now: <b>{offUsed.join(", ")}</b>. Keep them and we'll check if we can print yours, or swap to another model.
        </p>
      )}

    </section>
    {!live && (
      <section className="mt-3">
        <button onClick={() => setWaitOpen(true)} className="w-full px-4 py-3 text-sm rounded-lg bg-accent text-[#0f0f0f] font-semibold cursor-pointer min-h-11 uppercase tracking-wide">
          <GlitchSwap texts={[`${SITE.waitlist.name} Waiting List`, `${SITE.waitlist.discountPercent}% coupon code!`]} />
        </button>
      </section>
    )}
    </>
  );

  return (
    <div>
      {party > 0 && <Confetti key={party} onDone={() => setParty(0)} />}
      {/* themes */}
      <div className="mb-5">
        <ThemeFilmstrip
          aspect="aspect-[8/5]"
          extra={unlockUi}
          items={[
            ...themes.map((t) => ({
              id: t.id, build: t.build,
              // the Studio shows every theme; mark the ones the public site hides or locks
              name: FM1_PUBLIC_VIEW ? t.name : `${t.name}${!t.enabled ? " · OFF" : t.lock ? " · LOCKED" : ""}${t.viewOnly ? " · VIEW ONLY" : ""}`,
            })),
            ...(saved.map((t) => { try { return t.id === editingSaved ? { id: t.id, name: "Update?", build } : { id: t.id, name: t.name, build: decodeFm1(t.code) }; } catch { return null; } })
              .filter(Boolean) as { id: string; name: string; build: Fm1Build }[]),
            ...(isDraft && !editingSaved ? [{ id: "__draft", name: "Not saved", build }] : []),
          ].map((t) => ({
            id: t.id, name: t.name, draft: t.id === "__draft" || t.id === editingSaved, reveal: t.id === justUnlocked ? "UNLOCKED !!!" : undefined, removable: t.id !== "__draft" && t.id !== editingSaved && !FIXED_THEMES.some((f) => f.id === t.id),
            thumb: <Fm1Thumb tr={isT} build={FIXED_THEMES.some((f) => f.id === t.id) ? { ...t.build, mode } : norm({ ...cloneBuild(t.build), mode })} hex={hex} factory={fac} />,
          }))}
          onRemove={(id) => { const list = saved.filter((x) => x.id !== id); setSaved(list); storeSaved(list); }}
          activeId={isDraft ? editingSaved ?? "__draft" : themeId || null}
          onSelect={(id) => {
            if (id === "__draft") return setNaming(true);   // the unsaved card: offer to save it
            if (id === editingSaved) return setUpdating(true);   // an edited saved theme: update it or save a new one
            // own edits that are not saved as a theme would be lost: ask first
            if (isDraft) return setPendingTheme(id);
            applyTheme(id);
          }}
        />
      </div>

      {hasExclusive && mode !== "case" && (
        <p className="mb-4 -mt-2 border-l-2 border-accent pl-3 text-xs font-medium text-accent">
          This theme includes exclusive parts that are not open for customization yet. You can order it as it is; changing anything removes them.
        </p>
      )}

      <div ref={editor} style={{ scrollMarginTop: 76 }} className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        {/* 3D */}
        <div className="sticky top-[73px] z-30 min-w-0 self-start bg-[#0d0d0c]/95 backdrop-blur pb-2 -mx-4 px-4 lg:mx-0 lg:px-0 lg:bg-transparent lg:backdrop-blur-none lg:top-[88px]">
          <div className="relative" data-keep-radial>
            <div ref={host} className="w-full h-[46vh] min-h-[280px] sm:h-auto sm:aspect-[4/3] sm:max-h-[32vh] lg:max-h-none rounded-xl overflow-hidden border border-border bg-[#1f2125]" />
            <span className="pointer-events-none absolute right-2 top-2 hidden sm:block mono text-[8px] leading-none tracking-wider text-white/45">LOW-POLY PREVIEW · NOT FINAL QUALITY</span>
            <div className="pointer-events-none absolute left-2 top-2 sm:left-3 sm:top-3 bg-black/60 px-2 py-1 sm:px-2.5 sm:py-1.5">
              <span className="ks block text-[11px] sm:text-xl leading-none text-white">{partLabel}</span>
            </div>
            {hist.length > 0 && !selKnob && (
              <button onClick={undo} title="Undo (Ctrl+Z)" className={`${radial ? "max-sm:hidden " : ""}absolute right-2 bottom-2 z-20 mono text-[10px] sm:text-[11px] px-2 sm:px-2.5 min-h-7 sm:min-h-8 border border-border-light bg-[#0d0d0c]/85 text-text-primary hover:border-accent hover:text-accent cursor-pointer`}>↶ UNDO</button>
            )}
            {soonAsk && (
              <div className="pointer-events-none absolute inset-x-0 top-3 z-40 flex justify-center px-3">
                <div key={soonAsk.text} className="pointer-events-auto max-w-xs border-2 border-accent bg-[#0d0d0c]/95 px-3 py-2 sm:px-4 sm:py-3 text-center" style={{ animation: "soonBox 1.4s steps(1, end) 1" }}>
                  <span className="mono text-[10px] text-accent tracking-wider">SOON</span>
                  <p className="mt-1 text-xs sm:text-sm text-text-primary">{soonAsk.text}</p>
                </div>
              </div>
            )}
            {/* your device color: a tab at the bottom center, click it and the choices slide up over the 3D view.
                The current color lives on the tab, the others are in the drawer; picking one swaps them and the drawer stays open.
                Clicking the tab or anywhere outside closes it. */}
            <div ref={facRef} className="pointer-events-none absolute inset-x-0 bottom-0 z-30 overflow-hidden">
              <div className="transition-transform duration-300 ease-out" style={{ transform: facOpen ? "translateY(0)" : "translateY(calc(100% - 32px))" }}>
                <div className="flex justify-center">
                  <button onClick={() => setFacOpen(!facOpen)} aria-label="Device color" aria-expanded={facOpen}
                    className="pointer-events-auto group relative h-7 min-w-[140px] sm:h-8 sm:min-w-[190px] px-7 sm:px-9 cursor-pointer">
                    <svg viewBox="0 0 190 32" preserveAspectRatio="none" className="absolute inset-0 w-full h-full text-border-light group-hover:text-accent transition-colors" aria-hidden="true">
                      <path d="M0 32 C16 32 18 1 34 1 L156 1 C172 1 174 32 190 32 Z" fill="rgba(13,13,12,0.45)" stroke="currentColor" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                    </svg>
                    <span className="relative flex h-full items-center justify-center gap-2 pt-0.5 whitespace-nowrap">
                      <span className="w-5 h-5 rounded-[5px] border border-white/40" style={{ background: `linear-gradient(135deg, ${fac.body} 55%, ${fac.keys} 55%)` }} />
                      <span className="mono text-[10px] tracking-wider text-white/55 group-hover:text-white/80 transition-colors">DEVICE COLOR{kitUp && <span className="text-accent"> · BARE</span>}</span>
                    </span>
                  </button>
                </div>
                <div className="pointer-events-auto border-t border-border-light bg-[#0d0d0c]/45 backdrop-blur-[3px] px-3 py-3">
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {mode === "case" && (
                      <button onClick={() => setKitUp(!kitUp)} aria-pressed={kitUp}
                        className={`inline-flex items-center gap-2 px-2 sm:px-3 min-h-9 text-[11px] sm:text-xs border cursor-pointer transition-colors ${kitUp ? "border-accent text-accent" : "border-border-light text-text-primary hover:border-accent"}`}>
                        {kitUp ? "Show faceplate" : "Hide faceplate"}
                      </button>
                    )}
                    {/* phone: 3 colors at a time with arrows (or a swipe), so the drawer stays low over the 3D view */}
                    {typeof window !== "undefined" && window.innerWidth < 640 ? (
                      <SwipePicker items={FACTORY_COLORS} current={Math.max(0, FACTORY_COLORS.findIndex((f) => f.id === factory))}
                        onPick={(i) => setFactory(FACTORY_COLORS[i].id)} keyOf={(f) => f.id}
                        render={(f, picked) => (
                          <span title={f.name} className={`block w-10 h-10 rounded-md border-2 p-0.5 ${picked ? "border-accent" : "border-border"}`}>
                            <span className="block w-full h-full rounded-sm" style={{ background: `linear-gradient(135deg, ${f.body} 55%, ${f.keys} 55%)` }} />
                          </span>
                        )} />
                    ) : FACTORY_COLORS.filter((f) => f.id !== factory).map((f) => (
                      <button key={f.id} title={f.name} aria-label={f.name} onClick={() => setFactory(f.id)}
                        className="w-10 h-10 rounded-md border-2 border-border hover:border-accent cursor-pointer p-0.5 transition-colors">
                        <span className="block w-full h-full rounded-sm" style={{ background: `linear-gradient(135deg, ${f.body} 55%, ${f.keys} 55%)` }} />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
            {radial && (
        <RadialColorMenu colors={target.k === "fp" ? caseColors.filter((c) => !c.knobsOnly) : knobColors} currentId={curId} title={targetLabel.replace(/^KNOBS? /, "").replace(" · ", " ")}
          onPick={(id) => setColor(id)} onPreview={setPreview} onClose={() => { setPreview(null); setRadial(false); }}>
          {/* the case colors are limited for the launch: say more are on the way */}
          {mode === "case" && target.k === "fp" && (
            <span className="px-2 sm:px-3 min-h-7 sm:min-h-9 flex items-center text-[11px] sm:text-xs text-text-muted bg-[#0d0d0c]/90">More colors coming soon</span>
          )}
          {mode === "case" && target.k === "fp" && target.part === "side" && build.side !== null && (
            <button onClick={() => edit((b) => { b.side = null; })} className="px-2 sm:px-3 min-h-7 sm:min-h-9 text-[11px] sm:text-xs border border-border-light text-text-primary cursor-pointer bg-[#0d0d0c]/90">Follow faceplate</button>
          )}
          {mode === "case" && target.k === "fp" && target.part === "logo" && build.logo !== null && (
            <button onClick={() => edit((b) => { b.logo = null; })} className="px-2 sm:px-3 min-h-7 sm:min-h-9 text-[11px] sm:text-xs border border-border-light text-text-primary cursor-pointer bg-[#0d0d0c]/90">Auto (black or white)</button>
          )}
          {mode === "case" && target.k === "fp" && (target.part === "accent" || target.part === "bezel") && (
            <button onClick={() => edit((b) => { b.bezel = b.bezel === NO_BEZEL ? null : NO_BEZEL; })} className="px-2 sm:px-3 min-h-7 sm:min-h-9 text-[11px] sm:text-xs border border-border-light text-text-primary cursor-pointer bg-[#0d0d0c]/90">
              {build.bezel === NO_BEZEL ? "Restore bezel" : "Delete bezel"}
            </button>
          )}
          {mode === "case" && target.k === "fp" && target.part === "bezel" && build.bezel !== null && build.bezel !== NO_BEZEL && (
            <button onClick={() => edit((b) => { b.bezel = null; })} className="px-2 sm:px-3 min-h-7 sm:min-h-9 text-[11px] sm:text-xs border border-border-light text-text-primary cursor-pointer bg-[#0d0d0c]/90">Follow labels</button>
          )}
          {target.k === "knob" && selKnob && (
            <>
              {(hasCap(build.knobs[selKnob].style, build.knobs[selKnob].height) ? (["body", "cap"] as const) : (["body"] as const)).map((part) => (
                <button key={part} onClick={() => setTarget({ k: "knob", slot: selKnob, part })}
                  className={`px-2 sm:px-3 min-h-7 sm:min-h-9 text-[11px] sm:text-xs border cursor-pointer bg-[#0d0d0c]/90 ${isTarget({ k: "knob", slot: selKnob, part }) ? "border-accent text-accent" : "border-border-light text-text-primary"}`}>
                  {part === "body" ? "Body" : "Cap"}
                </button>
              ))}
            </>
          )}
        </RadialColorMenu>
      )}
            {/* the selected knob: its picture (renders only, see public/renders/README.md), a rounded triangle on each side to change the model, and its name */}
            {sel && selKnob && (() => {
              const spec = KNOB_SPECS[`${sel.style}_${sel.height}`];
              // the base picture's plate is a diamond with its tips at 7% and 93% of the width, at 53% of the height:
              // the triangles sit inside it, near the left and right tips, pointing out like the plate itself
              const tri = "pointer-events-auto absolute w-7 h-7 sm:w-10 sm:h-10 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center text-accent hover:text-white active:scale-90 transition cursor-pointer drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]";
              const Tri = ({ dir }: { dir: "l" | "r" }) => (
                <svg viewBox="0 0 24 24" className="w-4 h-4 sm:w-6 sm:h-6" style={dir === "r" ? { transform: "scaleX(-1)" } : undefined} aria-hidden="true">
                  <path d="M17 5 L6 12 L17 19 Z" fill="currentColor" stroke="currentColor" strokeWidth="3.4" strokeLinejoin="round" />
                </svg>
              );
              return (
                <div className="pointer-events-none absolute left-2 bottom-2 w-[30%] sm:w-[42%] max-w-72">
                  <KnobRender style={sel.style} height={sel.height} slot={selKnob} body={hex(sel.body)} cap={hex(sel.cap)} bodyT={isT(sel.body)} capT={isT(sel.cap)} size={256} fluid />
                  <button onClick={() => stepModel(-1)} className={tri} style={{ left: "20%", top: "53%" }} aria-label="Previous knob model"><Tri dir="l" /></button>
                  <button onClick={() => stepModel(1)} className={tri} style={{ left: "80%", top: "53%" }} aria-label="Next knob model"><Tri dir="r" /></button>
                  <span className="absolute inset-x-0 bottom-[7%] flex justify-center"><span className="ks whitespace-nowrap bg-black/60 px-1 sm:px-2 py-0.5 sm:py-1 text-[8px] sm:text-base leading-none text-white">{allKnobs && <span className="text-accent mr-1.5">ALL ·</span>}{spec?.name ?? `${sel.style} ${sel.height}`}{!knobOn(sel.style, sel.height) && <span className="text-amber-300 ml-1.5">· OUT OF STOCK</span>}</span></span>
                </div>
              );
            })()}
          </div>
          <div className="mt-2 space-y-2">
          {/* phone: the same two buttons, right under the 3D view instead of far below */}
          {mode === "case" && !selKnob && (
            <div className="lg:hidden flex flex-wrap items-center gap-2 text-xs" data-keep-radial>
              {viewOnly ? viewOnlyNote : renderFpButtons()}
              {hasExclusive && !viewOnly && <div className="basis-full pt-1">{exclusiveNote}</div>}
            </div>
          )}
          {/* knob card */}
          {sel && selKnob && (
            <section className="border border-border bg-surface-card p-2 sm:p-3" data-keep-radial>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 mb-2">
                <span className="text-sm font-semibold text-text-primary">Knob {SLOT_NAME[selKnob]}</span>
                {/* mode: every change goes to all 8 knobs (checking it copies this knob to the others first) */}
                <label className={`inline-flex items-center gap-2 px-2 sm:px-3 min-h-7 sm:min-h-9 text-[11px] sm:text-xs border cursor-pointer transition-colors ${allKnobs ? "border-accent text-accent" : "border-border text-text-muted hover:border-accent hover:text-accent"}`}>
                  <input type="checkbox" checked={allKnobs} onChange={(e) => toggleAll(e.target.checked)} className="w-4 h-4 accent-[#FF5A1F] cursor-pointer" />
                  Affect all
                </label>
                <div className="flex items-center gap-5">
                  <button onClick={undo} disabled={hist.length === 0} title="Undo (Ctrl+Z)" className="mono text-xs text-text-muted hover:text-accent cursor-pointer disabled:opacity-30 disabled:cursor-default disabled:hover:text-text-muted">↶ UNDO</button>
                  <button className="text-xs text-text-muted cursor-pointer" onClick={clearSel}>Done</button>
                </div>
              </div>
              <div className="flex flex-wrap sm:flex-nowrap gap-2 sm:gap-3">
                <div className={`grid sm:block transition-[grid-template-rows] duration-300 ease-out ${specsOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"} order-2 sm:order-1 basis-full sm:basis-auto sm:flex-1 min-w-0`}>
                  <div className="overflow-hidden min-h-0">
                  <KnobStats variant={`${sel.style}_${sel.height}`} />
                  {import.meta.env.DEV && !FM1_PUBLIC_VIEW && selKnob && (() => {
                    // Studio only: where the cap sits on a knob model added in the Studio, live in 3D, then Save
                    const ex = EXTRA_KNOBS.find((k) => k.style === sel.style && k.height === sel.height);
                    if (!ex || !hasCap(sel.style, sel.height)) return null;
                    const vol = selKnob === "vol";
                    const key = `${ex.style}_${ex.height}_${vol ? "vol" : "fn"}`;
                    const cur = capTune[key] ?? (vol ? ex.volCapY : ex.capY);
                    return (
                      <div className="mt-2 flex flex-wrap items-center gap-2 border border-dashed border-accent/50 px-2 py-1.5">
                        <span className="mono !text-accent text-[10px]">STUDIO · {vol ? "VOL " : ""}CAP HEIGHT</span>
                        <input type="range" min={-8} max={4} step={0.05} value={cur} className="accent-[#FF5A1F] flex-1 min-w-24"
                          onChange={(e) => { const v = +e.target.value; setCapTune((t) => ({ ...t, [key]: v })); scene.current?.setExtraCapY(`${ex.style}_${ex.height}`, vol, v); }} />
                        <span className="font-mono text-xs w-16 text-right">{cur.toFixed(2)} mm</span>
                        <button className="mono text-[10px] px-2 py-1 border border-accent/60 !text-accent cursor-pointer hover:bg-accent hover:!text-[#0D0D0C]"
                          onClick={() => void import("@/features/admin/fm1KnobsFile.ts").then((m) =>
                            m.saveFm1Knobs(EXTRA_KNOBS.map((k) => (k === ex ? { ...k, [vol ? "volCapY" : "capY"]: Math.round(cur * 100) / 100 } : k))))}>
                          Save
                        </button>
                      </div>
                    );
                  })()}
                  {(() => {
                    const sp = KNOB_SPECS[`${sel.style}_${sel.height}`];
                    return sp && (
                      <p className="mono mt-2 text-text-muted">
                        {sp.name}: {sp.d.toFixed(2)} cm wide, {sp.h.toFixed(2)} cm tall
                      </p>
                    );
                  })()}
                  </div>
                </div>
                <div className="order-1 sm:order-2 flex flex-row sm:flex-col w-full sm:w-auto justify-center gap-2 text-xs" data-keep-radial>
                  {(["cap", "body"] as const).map((part) => {
                    const on = target.k === "knob" && target.slot === selKnob && target.part === part;
                    return (
                      <button key={part} onClick={() => { setTarget({ k: "knob", slot: selKnob, part }); openRadial(); }}
                        className={`inline-flex flex-1 sm:flex-none items-center justify-center sm:justify-start gap-2 px-2 sm:px-3 min-h-8 sm:min-h-9 border cursor-pointer ${on ? "border-accent text-accent" : "border-border-light text-text-primary hover:border-accent"}`}>
                        <span className="w-4 h-4 rounded-full border border-white/40" style={{ background: hex(sel[part]) }} />
                        {part === "body" ? "Body color" : "Cap color"}
                      </button>
                    );
                  })}
                  <button onClick={() => setSpecsOpen(!specsOpen)} aria-expanded={specsOpen}
                    className="sm:hidden px-2 min-h-8 border border-border-light text-[11px] text-text-muted hover:text-accent cursor-pointer">
                    Specs {specsOpen ? "▴" : "▾"}
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* bezel type: the basic ring, or the badge bezel with a strip for the firmware name */}
          {FEAT.badge && mode === "case" && target.k === "fp" && (target.part === "bezel" || target.part === "logo") && (
            <section>
              <div className="flex flex-wrap items-center gap-2 mb-2 text-xs text-text-muted">
                <span className="font-semibold tracking-wider text-text-primary">BEZEL TYPE:</span>
                {([["Basic", false], ["Badge (firmware)", true]] as const).map(([label, isBadge]) => (
                  <button key={label}
                    onClick={() => { edit((b) => { b.badge = isBadge ? (b.badge ?? unlockedBadges[0] ?? null) : null; }); pickFp("bezel"); }}
                    className={`px-2 py-1 border cursor-pointer ${(build.badge !== null) === isBadge ? "border-accent text-accent" : "border-border"}`}>
                    {label}
                  </button>
                ))}
              </div>
              {build.badge !== null && (
                <div className="flex flex-wrap items-center gap-2 mb-3 text-xs text-text-muted">
                  <span className="font-semibold tracking-wider text-text-primary">FIRMWARE:</span>
                  {unlockedBadges.map((fw) => (
                    <button key={fw} onClick={() => edit((b) => { b.badge = fw; })}
                      className={`px-2 py-1 border cursor-pointer ${build.badge === fw ? "border-accent text-accent" : "border-border"}`}>
                      {firmwareById(fw)?.name ?? fw}
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          
          </div>
          <p className="hidden lg:block text-[11px] text-text-muted mt-1">Drag to orbit, scroll to zoom, tap a part to edit it. Preview only.</p>
          {/* desktop: the order code sits under the 3D view, so the left column is never empty */}
          <div className="hidden lg:block">{codePanel}</div>
        </div>

        {/* controls */}
        <div className="space-y-4 min-w-0">
          <section className="bg-surface-card border border-border p-2 w-3/5 mx-auto sm:w-1/2 lg:w-4/5 lg:mx-0 lg:mr-auto" data-keep-radial>
            <Fm1TopView
              build={shown}
              tr={isT}
              hex={hex}
              factory={fac}
              ix={{
                selKnob,
                selFp: target.k === "fp" && !selKnob ? target.part : null,
                selGroup: target.k === "group" ? { g: target.g, part: target.part } : null,
                groupVal,
                onKnob: (s, part) => { pickKnob(s, part); openRadial(); },
                hover,
                label: partLabel,
                onHover: (h) => {
                  if (!h) return setHover(null);
                  if (h.group) return setHover({ names: GROUPS[h.group.g].map((x) => `mat_knob_${x}_${h.group!.part}`), group: h.group });
                  if (h.slot) return setHover({ names: h.part ? [`mat_knob_${h.slot}_${h.part}`] : [`mat_knob_${h.slot}_body`, `mat_knob_${h.slot}_cap`], slot: h.slot, part: h.part });
                  const part = h.fp ?? "body";
                  setHover({ names: fpMats(effPart(part), build.side === null), fp: part });
                },
                onFaceplate: () => { pickFaceplate(); openRadial(); },
                onBezel: () => { pickFp("bezel"); openRadial(); },
                onLogo: () => { pickFp("logo"); openRadial(); },
                onGroup: (g, part) => { if (isViewOnly(themeId)) return setSoonAsk({ text: VIEW_ONLY_TIP }); setSelKnob(null); setTarget({ k: "group", g, part }); openRadial(); },
              }}
            />
          </section>

          {/* the two color parts of the case as buttons (the accent is small and easy to miss), plus what is coming */}
          {mode === "case" && (
            <div className="hidden lg:flex lg:w-4/5 lg:mr-auto flex-wrap items-center gap-2 text-xs" data-keep-radial>
              {viewOnly ? viewOnlyNote : renderFpButtons()}
              {hasExclusive && !viewOnly && <div className="basis-full pt-1">{exclusiveNote}</div>}
            </div>
          )}

        </div>
      </div>


      {/* phone and tablet: after the controls */}
      <div className="lg:hidden">{codePanel}</div>

      {import.meta.env.DEV && (
        <p className="text-[11px] text-center mt-3">
          <button className="mono text-accent underline cursor-pointer"
            onClick={() => { try { localStorage.setItem("fm1_public", FM1_PUBLIC_VIEW ? "0" : "1"); } catch { /* no storage */ } location.reload(); }}>
            STUDIO: {FM1_PUBLIC_VIEW ? "showing the PUBLIC view (click for all features)" : "all features ON (click to preview the public view)"}
          </button>
          {unlocked.length > 0 && (
            <button className="mono text-accent underline cursor-pointer ml-3"
              onClick={() => { clearUnlocked(); setUnlocked([]); setUnlockMsg(""); }}>
              lock my unlocked themes again ({unlocked.length})
            </button>
          )}
        </p>
      )}
      <p className="text-[11px] text-text-muted mt-3 text-center">FM1 Kustomizer v{FM1_VERSION} · build {typeof __BUILD__ !== "undefined" ? __BUILD__ : "restart server"}</p>
      {updating && editingSaved && (
        <ConfirmModal title="Update this theme?" text={`You changed "${saved.find((x) => x.id === editingSaved)?.name}". Update it, or keep it as it was and save your version as a new theme.`}
          yes="Save as new" no="Cancel" alt={{ label: "Update", onClick: () => { updateSaved(editingSaved); setUpdating(false); } }}
          onYes={() => { setUpdating(false); setNaming(true); }} onNo={() => setUpdating(false)} />
      )}
      {naming && (
        <SaveThemeModal defaultName={nextName()} onClose={() => setNaming(false)}
          onSave={(name) => { setThemeId(saveCustom(name)); setNaming(false); }} />
      )}
      {pendingTheme && (
        <ConfirmModal title="Change theme?" text="Your current customization will be lost. Save it as a new theme first to keep it."
          yes="Load without saving" alt={{ label: "Save mine, then load", onClick: () => { saveCustom(); applyTheme(pendingTheme); setPendingTheme(null); } }} onYes={() => { applyTheme(pendingTheme); setPendingTheme(null); }} onNo={() => setPendingTheme(null)} />
      )}
      {thanks && <OrderCopiedModal code={code} copied={copyOk} onSaveImage={saveImage} onClose={() => setThanks(false)} />}
      {waitOpen && <NotifyModal productId={SITE.waitlist.id} productName={SITE.waitlist.name} type="launch" title={`${SITE.waitlist.name} waiting list`} blurb={waitBlurb} discountCode={SITE.waitlist.discountCode} discountPercent={SITE.waitlist.discountPercent} discountUntil={SITE.waitlist.discountUntil} onClose={() => setWaitOpen(false)} />}
    </div>
  );
}
