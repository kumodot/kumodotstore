// POKZ 3D preview (prototype). Load the case GLB, color the parts, pick them with the mouse,
// corner brackets on the selected and hovered part (same look as the FM1 Kustomizer).
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { KnobConfig } from "./pokzCode.ts";
import { POKZ_PRINT_LOOK, type PrintLook } from "@/data/pokzLook.ts";

/** The parts that get their own material. Everything else in the GLB keeps its exported material. */
export const PAD_PARTS = Array.from({ length: 16 }, (_, i) => `pad_${String(i + 1).padStart(2, "0")}`);
export const FN_PARTS = ["btn_smp", "btn_patt", "btn_bpm", "btn_star", "btn_fx", "btn_rec"];
export const TAB_PARTS = ["tab_top", "tab_bottom"];
export const KNOB_PARTS = ["knob1", "knob2", "lever", "lever_handle"];
// logo_shield (the logo on the shield, a child of shield_cover) always copies the color of logo_bat (the battery cover logo)
export const COLOR_PARTS = [...PAD_PARTS, ...FN_PARTS, "btn_play", "pads_led", "FACEPLATE", "back", "bezel", "shield_cover", "logo_shield", ...TAB_PARTS, ...KNOB_PARTS];
// GLB nodes that are colored as a part with another name: the lever (own color) sits on knob slot 1, KNOB on slot 2, KNOB_1 is our copy on slot 1
const NODE_PART: Record<string, string> = { LEVER: "lever", KNOB_1: "knob1", KNOB: "knob2", LEVER_HANDLE: "lever_handle" };
const partName = (o: THREE.Object3D) => NODE_PART[o.name] ?? o.name;
/** Visible, and every parent visible too. */
const shown = (o: THREE.Object3D | null) => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
const HIDDEN = /^Bambu_Plate/;   // stray print-plate helpers left in the export
// Model-only parts carry the models they belong to at the end of their name: badge_jp_koii, mask_pads_pokz02,
// mask_mic_pokz02_koii (shared). A part with no model tag is on every model.
export const MODEL_TAGS = ["pokz01", "pokz02", "koii"] as const;
export type ModelTag = (typeof MODEL_TAGS)[number];
// parts of the Pocket Operator that follow the buyer's PO model (YOUR POCKET OPERATOR): never picked, never black
const DEVICE_LOOK = ["device_color", "device_screen"];
const VIEW_SHIFT = 0.14;
// Smooth the shield's normals across edges up to this angle, so its bevels read soft. 0 = off (exported normals).
const SHIELD_SMOOTH_DEG = 50;
// Same for the pad LEDs: they came out faceted.
const LED_SMOOTH_DEG = 60;
// The lever handle came out with broken shading: smooth its normals, and no print lines on it (the ring projection
// made a mess of its sides).
const HANDLE_SMOOTH_DEG = 45;
// Printed look on the shield (not acrylic or glass): a very light normal map of diagonal print lines projected from the top.
// 0 = off. PRINT_LINE_MM: distance between two lines.
const SHIELD_LINES_STRENGTH = 0.1;
const PRINT_LINE_MM = 0.6;
// The print lines on the case parts (not the device) are set in the Studio panel (PRINT LOOK, src/data/pokzLook.ts):
// one top projection for every part so the lines run across parts, diagonal on the case, horizontal on the buttons,
// rings (a cylinder projection) on the knobs and the lever.

/** A tileable normal map of diagonal ridges (16 per tile), drawn on a canvas. */
function printLinesNormalMap(horizontal = false, lines = 16): THREE.CanvasTexture {
  const N = 256;
  const cv = document.createElement("canvas");
  cv.width = cv.height = N;
  const g = cv.getContext("2d")!;
  const img = g.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    // height = rounded ridges along the diagonal; the normal tilts with its slope
    const t = ((horizontal ? y : x + y) / N) * lines * Math.PI * 2;
    const slope = Math.cos(t);                         // d(height)/d(x+y), same for x and y
    const nx = horizontal ? 0 : -slope * 0.5, ny = horizontal ? -slope * 0.7 : -slope * 0.5, nz = 1;
    const l = Math.hypot(nx, ny, nz);
    const i = (y * N + x) * 4;
    img.data[i] = ((nx / l) * 0.5 + 0.5) * 255;
    img.data[i + 1] = ((ny / l) * 0.5 + 0.5) * 255;
    img.data[i + 2] = ((nz / l) * 0.5 + 0.5) * 255;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** UVs projected from the top (the X/Z plane of the mesh, in mm): one tile every `tileMm`. */
function topProjectedUVs(geo: THREE.BufferGeometry, tileMm: number) {
  const pos = geo.getAttribute("position");
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) { uv[i * 2] = pos.getX(i) / tileMm; uv[i * 2 + 1] = pos.getZ(i) / tileMm; }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

/** UVs in mm, in the space of `root` so every mesh shares one projection (lines continue across parts). The line spacing
 *  is the texture's repeat. "top": projected from above. "cyl": around the part's vertical axis (u = arc length, v = height),
 *  so horizontal lines become rings on knobs. */
function sharedUVs(mesh: THREE.Mesh, root: THREE.Object3D, mode: "top" | "cyl") {
  root.updateMatrixWorld(true);
  const rel = new THREE.Matrix4().copy(root.matrixWorld).invert().multiply(mesh.matrixWorld);
  const geo = mesh.geometry.clone();                  // geometry can be shared by copies (second knob), each needs its own UVs
  const pos = geo.getAttribute("position");
  const pts = Array.from({ length: pos.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(rel));
  const uv = new Float32Array(pos.count * 2);
  if (mode === "top") {
    pts.forEach((v, i) => { uv[i * 2] = v.x; uv[i * 2 + 1] = v.z; });
  } else {
    const c = new THREE.Box3().setFromPoints(pts).getCenter(new THREE.Vector3());
    const r = pts.reduce((a, v) => a + Math.hypot(v.x - c.x, v.z - c.z), 0) / Math.max(1, pts.length);
    pts.forEach((v, i) => { uv[i * 2] = Math.atan2(v.z - c.z, v.x - c.x) * r; uv[i * 2 + 1] = v.y; });
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  mesh.geometry = geo;
}

// One audio context for the snap sounds, unlocked by the first touch: phone browsers only let sound start inside a tap,
// and the snap plays later (at the end of an animation), so a context made there stayed silent.
let audio: AudioContext | null = null;
function unlockAudio() {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    audio ??= new AC();
    if (audio.state === "suspended") void audio.resume();
  } catch { /* no audio */ }
}   // the start view puts the case this much (of the view width) left of center
const tagsOf = (name: string) => MODEL_TAGS.filter((t) => new RegExp(`_${t}(?=_|$)`, "i").test(name));

export type ColorLookup = { hex: (id: string) => string; translucent: (id: string) => boolean };
type Brackets = { halo: SVGPathElement; light: SVGPathElement };

/** A fake studio HDR for the glossy parts (shield, LEDs): a dark room with a few bright softboxes, so they get crisp highlights. */
function glossEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const env = new THREE.Scene();
  env.add(new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshBasicMaterial({ color: 0x1a1b1e, side: THREE.BackSide })));
  const box = (w: number, h: number, pos: [number, number, number], power: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(...pos);
    m.lookAt(0, 0, 0);
    env.add(m);
  };
  box(4, 1.2, [-2, 4.5, 1], 6);     // big top softbox, above-left like the key light
  box(1, 3, [4.5, 1, 1.5], 3);      // tall strip on the right
  box(3, 0.6, [0, 1.5, -4.5], 2);   // thin strip behind
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(env, 0.02).texture;
  pm.dispose();
  return tex;
}

/** A soft rounded-rectangle blob drawn on a canvas: the fake contact shadow under the case. */
function shadowTexture(aspect: number): THREE.CanvasTexture {
  const W = 256, H = Math.max(64, Math.round(256 / aspect));
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const g = cv.getContext("2d")!;
  const m = 0.2;   // margin left for the blur
  g.filter = `blur(${Math.round(W * 0.06)}px)`;
  g.fillStyle = "#000";
  g.beginPath();
  g.roundRect(W * m, H * m, W * (1 - 2 * m), H * (1 - 2 * m), W * 0.06);
  g.fill();
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class PokzScene {
  private el: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 0.005, 5);
  private controls: OrbitControls;
  private resizeObs: ResizeObserver;
  private raf = 0;
  private resumeTimer = 0;
  private root: THREE.Group | null = null;
  private mats: Record<string, THREE.MeshPhysicalMaterial> = {};
  private partMeshes: THREE.Mesh[] = [];
  private partOf = new Map<THREE.Object3D, string>();
  private lever: THREE.Object3D | null = null;
  private knobOn1: THREE.Object3D | null = null;   // our copy of KNOB on placeholder 1 (KK setup)
  private knobOn1Base = new THREE.Vector3();         // its place on slot 1
  private spareOffset = new THREE.Vector3();         // knobs & lever kit: the third knob waits beside the case (parent space)
  private spins: { node: THREE.Object3D; q0: THREE.Quaternion; p0: THREE.Vector3; pivot: THREE.Vector3; axis: THREE.Vector3; t: number }[] = [];
  private slotCenter: Record<1 | 2, THREE.Vector3 | null> = { 1: null, 2: null };   // world centers of pholder_knob1/2: the spin axes
  private knobCfg: KnobConfig | null = null;
  // the device is black; a cool rim light on its edges keeps it from melting into the dark background
  private deviceMat = (() => {
    const m = new THREE.MeshPhysicalMaterial({ color: 0x141517, roughness: 0.55, metalness: 0, specularIntensity: 0.3 });
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace(
        "#include <opaque_fragment>",
        "outgoingLight += vec3(0.11, 0.12, 0.14) * pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 2.4);\n#include <opaque_fragment>",
      );
    };
    m.customProgramCacheKey = () => "pokz-device-rim";
    return m;
  })();
  private glossEnv: THREE.Texture;
  private accentMat = new THREE.MeshPhysicalMaterial({ color: 0x292929, roughness: 0.5, metalness: 0, specularIntensity: 0.4 });
  // the screen glows on its own (a lit LCD): unlit, a dark green-gray until a capture is loaded
  private screenMat = new THREE.MeshBasicMaterial({ color: 0x1b201d });
  private screens = new Map<string, THREE.Texture | null>();
  private screenFade = -1;                           // 0..1 while a new screen lights up
  /** Top-level GLB parts outside the fixed list that still get their own color (badges, masks...). */
  extraParts: string[] = [];
  private origMat = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private ghost = new THREE.MeshStandardMaterial({ color: 0x9a9ea6, roughness: 0.7, transparent: true, opacity: 0.16, depthWrite: false });
  private overlay: SVGSVGElement;
  private brSel: Brackets;
  private brHover: Brackets;
  private hover: string | null = null;              // edit target under the mouse
  private selected: string[] = [];                  // edit targets being edited (a pad row, a column...)
  private shieldNode: THREE.Object3D | null = null;
  private shieldBase = new THREE.Vector3();
  private shieldLift = new THREE.Vector3();          // local offset for "up and away"
  private shieldT = 0;                               // 0 = away, 1 = on the case
  private shieldGoal = 0;
  private shieldLen = 0.05;                          // world distance it travels
  private ripple: THREE.Mesh | null = null;         // the ring that spreads from under the case when the shield clicks in
  private rippleT = -1;
  private lastT = performance.now();
  private dropT = -1;
  private editing = false;
  private shieldUp = false;                          // the shield is (partly) on the case
  private lastColors: Record<string, string> = {};                           // a part is selected: no idle spin
  private home: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;   // the framed start view
  private camTween: { from: THREE.Vector3; to: THREE.Vector3; ft: THREE.Vector3; tt: THREE.Vector3; t: number } | null = null;                                // a new SKU: the case drops into frame (0 -> 1), -1 = idle
  /** Which edit target a clicked part belongs to (locked parts hand the click to the part that drives them). */
  targetOf: (part: string) => string | null = (p) => p;
  onPick: (target: string | null) => void = () => {};
  onHover: (target: string | null) => void = () => {};
  colorOf: ColorLookup = { hex: (id) => id, translucent: () => false };

  constructor(el: HTMLElement) {
    this.el = el;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 0.9;
    const cv = this.renderer.domElement;
    cv.style.width = "100%";
    cv.style.height = "100%";
    cv.style.display = "block";
    cv.style.touchAction = "none";
    el.style.position = "relative";
    el.appendChild(cv);

    // corner brackets drawn in an SVG over the canvas, following the part every frame
    const ns = "http://www.w3.org/2000/svg";
    this.overlay = document.createElementNS(ns, "svg");
    this.overlay.setAttribute("style", "position:absolute;inset:0;width:100%;height:100%;pointer-events:none");
    const mk = (haloW: string, lightW: string, opacity: string): Brackets => {
      const halo = document.createElementNS(ns, "path");
      const light = document.createElementNS(ns, "path");
      for (const [p, stroke, w, op] of [[halo, "#0D0D0C", haloW, ".7"], [light, "#F8F6F0", lightW, opacity]] as const) {
        p.setAttribute("fill", "none");
        p.setAttribute("stroke", stroke);
        p.setAttribute("stroke-width", w);
        p.setAttribute("stroke-opacity", op);
        p.setAttribute("stroke-linecap", "square");
        this.overlay.appendChild(p);
      }
      return { halo, light };
    };
    this.brHover = mk("4", "2", ".75");
    this.brSel = mk("5", "2.5", "1");
    el.appendChild(this.overlay);

    // soft studio look: rough plastic, weak reflections, one key light from above-left, a weak rim
    this.scene.background = new THREE.Color("#1f2125");
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.glossEnv = glossEnvironment(this.renderer);
    this.scene.environmentIntensity = 0.3;   // low fill: light gray must not read as white
    const sun = new THREE.DirectionalLight(0xffffff, 1.8);
    sun.position.set(-0.12, 0.5, 0.1);
    this.scene.add(sun);
    const rim = new THREE.DirectionalLight(0xdfe8ff, 0.35);
    rim.position.set(0.3, 0.15, 0.25);
    this.scene.add(rim);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x202226, 0.15));

    this.controls = new OrbitControls(this.camera, cv);
    this.controls.enableDamping = true;
    this.controls.minDistance = 0.05;
    this.controls.maxDistance = 0.6;
    // no idle spin: the case waits, top view, so the keys are easy to tap
    this.controls.autoRotate = false;
    this.controls.autoRotateSpeed = 0.6;
    this.controls.addEventListener("start", () => {
      this.camTween = null;
      this.devFocusDist = 0;
      this.controls.autoRotate = false;
      window.clearTimeout(this.resumeTimer);
    });
    // after the buyer turns the case and lets go, it starts spinning slowly again after a few idle seconds,
    // but never while a part is being edited (the keys must stay still under the finger)
    this.controls.addEventListener("end", () => {
      window.clearTimeout(this.resumeTimer);
      this.resumeTimer = window.setTimeout(() => { if (!this.editing) this.controls.autoRotate = true; }, 4000);
    });

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(el);
    this.resize();
    this.bindPick();
    const loop = () => {
      this.raf = requestAnimationFrame(loop);
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
      this.stepShield();
      this.drawBracket(this.selected, this.brSel, 8);
      this.drawBracket(this.hover && !this.selected.includes(this.hover) ? [this.hover] : [], this.brHover, 14);
    };
    loop();
  }

  async load(url: string) {
    const gltf = await new GLTFLoader().loadAsync(url);
    const root = gltf.scene;
    root.scale.setScalar(0.001);          // Blender export is in mm
    root.updateMatrixWorld(true);

    root.traverse((o) => {
      if (HIDDEN.test(o.name)) o.visible = false;
      if (o.name === "LEVER") this.lever = o;
    });

    // second knob for the KK setup: a copy of KNOB moved from placeholder 2 onto placeholder 1
    const knob = root.getObjectByName("KNOB");
    const ph1 = root.getObjectByName("pholder_knob1");
    const ph2 = root.getObjectByName("pholder_knob2");
    if (knob && ph1 && ph2 && knob.parent) {
      const c1 = new THREE.Box3().setFromObject(ph1).getCenter(new THREE.Vector3());
      const c2 = new THREE.Box3().setFromObject(ph2).getCenter(new THREE.Vector3());
      this.slotCenter = { 1: c1.clone(), 2: c2.clone() };
      const off = c1.sub(c2);                                   // world offset
      off.applyMatrix4(new THREE.Matrix4().copy(knob.parent.matrixWorld).invert().setPosition(0, 0, 0));
      const copy = knob.clone(true);
      copy.position.add(new THREE.Vector3(off.x, 0, off.z));
      copy.name = "KNOB_1";
      copy.visible = false;
      knob.parent.add(copy);
      this.knobOn1 = copy;
      this.knobOn1Base.copy(copy.position);
      // the kit has a lever and 2 knobs but the case only 2 slots: the spare knob sits to the right of the case
      const kw = new THREE.Box3().setFromObject(knob).getSize(new THREE.Vector3()).x;
      const s1 = new THREE.Box3().setFromObject(ph1).getCenter(new THREE.Vector3());
      const s2 = new THREE.Box3().setFromObject(ph2).getCenter(new THREE.Vector3());
      // straight to the side of the knob on slot 2, on its line, one knob width of gap between them
      const spare = new THREE.Vector3(s2.x + kw * 1.1 - s1.x, 0, s2.z - s1.z);
      spare.applyMatrix4(new THREE.Matrix4().copy(knob.parent.matrixWorld).invert().setPosition(0, 0, 0));
      this.spareOffset.set(spare.x, 0, spare.z);
    }

    // extra parts: top-level nodes outside the fixed list (badges, masks, Silhouette...) get their own material too,
    // starting from the color they have in the GLB
    this.extraParts = root.children.map((o) => o.name).filter((n) => n && !HIDDEN.test(n) && !COLOR_PARTS.includes(partName({ name: n } as THREE.Object3D))
      && !["device", "KNOB", "LEVER", "KNOB_1", ...DEVICE_LOOK].includes(n));
    // the parts we color get a soft material; every mesh belongs to the nearest ancestor (or itself) that is a part
    root.traverse((o) => {
      if (!(o as THREE.Mesh).isMesh) return;
      const mesh = o as THREE.Mesh;
      let p: THREE.Object3D | null = o;
      while (p && !COLOR_PARTS.includes(partName(p)) && !this.extraParts.includes(p.name)) p = p.parent;
      // the PO model look: accent (knob tops) and screen
      for (let q: THREE.Object3D | null = o; q; q = q.parent) {
        if (q.name === "device_color") { mesh.material = this.accentMat; return; }
        if (q.name === "device_screen") { mesh.material = this.screenMat; return; }
      }
      if (!p) {
        let d: THREE.Object3D | null = o;
        while (d && d.name !== "device") d = d.parent;
        if (d) { mesh.material = this.deviceMat; return; }   // the Pocket Operator itself: always black
        // anything else keeps its color but loses the hard highlight too
        for (const m of [mesh.material].flat() as THREE.MeshStandardMaterial[]) {
          if ("roughness" in m) { m.roughness = Math.max(m.roughness, 0.6); m.metalness = Math.min(m.metalness, 0.1); }
        }
        return;
      }
      const part = partName(p);
      if (!this.mats[part]) {
        const m = new THREE.MeshPhysicalMaterial({ color: 0x888888, roughness: POKZ_PRINT_LOOK.roughness, metalness: 0, specularIntensity: POKZ_PRINT_LOOK.specular });
        const orig = [mesh.material].flat()[0] as THREE.MeshStandardMaterial | undefined;
        if (this.extraParts.includes(part) && orig?.color) m.color.copy(orig.color);
        if (part === "pads_led") {
          // clear and metallic, with crisp reflections from the fake studio HDR
          m.envMap = this.glossEnv;
          m.envMapIntensity = 2.0;           // was 1.4, more shine
          m.metalness = 0.5;
          m.clearcoat = 1;
          m.clearcoatRoughness = 0.03;
          m.specularIntensity = 1;
        }
        if (part === "shield_cover") {
          // frosted see-through plastic: real transmission, its roughness blurs what is behind it
          m.envMap = this.glossEnv;
          m.envMapIntensity = 2.0;           // stronger studio reflections on the shell
          m.transmission = 0.75;             // see-through and milky (0.55 hid the pads, full transmission showed the dark background)
          m.thickness = 1.6;                 // mm, the model is in mm
          m.ior = 1.5;
          m.attenuationDistance = 20;
          m.clearcoat = 1;
          m.clearcoatRoughness = 0.04;       // the glossy coat keeps the reflections sharp while the body blurs what is under it
          m.specularIntensity = 1;
          m.side = THREE.FrontSide;          // DoubleSide drew the inner ribs' back faces, sharp, through the shell
        }
        this.mats[part] = m;
      }
      mesh.material = this.mats[part];
      this.partMeshes.push(mesh);
      this.partOf.set(mesh, part);
    });

    // print lines: UVs for every case part (the maps themselves are put on by setPrintLook)
    for (const mesh of this.partMeshes) {
      const part = this.partOf.get(mesh)!;
      if (part === "pads_led" && LED_SMOOTH_DEG > 0) mesh.geometry = toCreasedNormals(mesh.geometry, THREE.MathUtils.degToRad(LED_SMOOTH_DEG));
      if (part === "lever_handle" && HANDLE_SMOOTH_DEG > 0) mesh.geometry = toCreasedNormals(mesh.geometry, THREE.MathUtils.degToRad(HANDLE_SMOOTH_DEG));
      if (part === "shield_cover" || part === "pads_led" || part === "lever_handle") continue;   // the shield has its own setup, LEDs stay clear
      sharedUVs(mesh, root, KNOB_PARTS.includes(part) ? "cyl" : "top");
    }
    this.setPrintLook(this.printLook);
    root.traverse((o) => { if ((o as THREE.Mesh).isMesh) this.origMat.set(o as THREE.Mesh, (o as THREE.Mesh).material); });
    this.scene.add(root);
    this.root = root;
    this.addFloorShadow();
    this.frame();
    // the shield waits off stage: a button drops it onto the case for a look, then it leaves again
    const sh = root.getObjectByName("shield_cover");
    if (sh && sh.parent) {
      this.shieldNode = sh;
      this.shieldBase.copy(sh.position);
      const size = this.visibleBox().getSize(new THREE.Vector3());
      const up = new THREE.Vector3(0, size.y * 2.2 + 0.02, 0);
      up.applyMatrix4(new THREE.Matrix4().copy(sh.parent.matrixWorld).invert().setPosition(0, 0, 0));
      this.shieldLift.copy(up);
      this.shieldLen = size.y * 2.2 + 0.02;
      sh.visible = false;
      // Only the outer face of the shell should show (with the blurred case under it). A depth-only copy of the shell is
      // drawn first, so its inner ribs fail the depth test and vanish. It is skipped while three.js renders what the
      // shell sees through (the transmission pass), or the case under it would disappear from that picture too.
      const prepass = new THREE.MeshBasicMaterial({ colorWrite: false });
      const sm = this.mats.shield_cover;
      if (sm && SHIELD_LINES_STRENGTH > 0) {
        const nm = printLinesNormalMap();
        sm.normalMap = nm;
        sm.normalScale.setScalar(SHIELD_LINES_STRENGTH);
        sm.clearcoatNormalMap = nm;                       // the lines show in the glossy reflections too
        sm.clearcoatNormalScale.setScalar(SHIELD_LINES_STRENGTH);
        sm.needsUpdate = true;
      }
      const shells: THREE.Mesh[] = [];
      sh.traverse((o) => { if ((o as THREE.Mesh).isMesh && this.partOf.get(o) === "shield_cover") shells.push(o as THREE.Mesh); });
      for (const mesh of shells) {
        if (SHIELD_SMOOTH_DEG > 0) mesh.geometry = toCreasedNormals(mesh.geometry, THREE.MathUtils.degToRad(SHIELD_SMOOTH_DEG));
        if (SHIELD_LINES_STRENGTH > 0) topProjectedUVs(mesh.geometry, PRINT_LINE_MM * 16);
        const d = new THREE.Mesh(mesh.geometry, prepass);
        d.name = "shield_depth";
        d.renderOrder = -2;
        d.raycast = () => {};
        d.onBeforeRender = (r) => { prepass.depthWrite = r.getRenderTarget() === null; };
        mesh.add(d);
      }
    }
  }

  /** What is shown, without the hidden helpers (which are far bigger than the case). */
  private visibleBox(): THREE.Box3 {
    const box = new THREE.Box3();
    this.root?.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh) box.expandByObject(o, false); });
    return box;
  }

  /** Invisible floor: only a soft blurred shadow under the case, a little toward the light's far side. Seen from below it disappears. */
  private addFloorShadow() {
    const box = this.visibleBox();
    const size = box.getSize(new THREE.Vector3());
    const c = box.getCenter(new THREE.Vector3());
    const w = size.x * 1.6, d = size.z * 1.6;    // the texture keeps a 20% margin on each side for the blur
    const mat = new THREE.MeshBasicMaterial({ map: shadowTexture(w / d), transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
    plane.rotation.x = -Math.PI / 2;            // faces up, culled from below
    plane.position.set(c.x + size.x * 0.04, box.min.y - size.y * 0.25, c.z + size.z * 0.02);
    plane.renderOrder = -1;
    plane.raycast = () => {};
    this.scene.add(plane);
  }

  /** Point the camera at the case: from the front, a little above. */
  /** Start view: from above, close, the whole case in frame, on the left side of the view so the right side is free
   *  for the color column (phone) or the color ring (desktop). The shift is a view offset: orbiting keeps it. */
  private frame() {
    const box = this.visibleBox();
    const c = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const usableW = 1 - 2 * VIEW_SHIFT;             // the case keeps clear of the right edge
    const dist = Math.max((c.z * 1.08) / 2 / tan, (c.x * 1.1) / 2 / (tan * this.camera.aspect * usableW)) + c.y / 2;
    this.controls.target.copy(center);
    this.camera.position.copy(center).add(new THREE.Vector3(0, 1, 0.18).normalize().multiplyScalar(dist));
    this.controls.update();
    this.home = { pos: this.camera.position.clone(), target: center.clone() };
  }

  private printLook: PrintLook = { ...POKZ_PRINT_LOOK };
  private lineMaps: { diag: THREE.Texture; horiz: THREE.Texture; rings: THREE.Texture } | null = null;

  /** Print lines and shine of the case parts (Studio, PRINT LOOK). Safe to call again with new values. */
  setPrintLook(look: PrintLook) {
    this.printLook = { ...look };
    if (!this.lineMaps) {
      const diag = printLinesNormalMap(), horiz = printLinesNormalMap(true), rings = horiz.clone();
      rings.needsUpdate = true;
      this.lineMaps = { diag, horiz, rings };
    }
    const { diag, horiz, rings } = this.lineMaps;
    // UVs are in mm and one tile holds 16 lines, so the repeat sets the distance between lines
    diag.repeat.setScalar(1 / (16 * Math.max(0.05, look.caseLineMm)));
    horiz.repeat.setScalar(1 / (16 * Math.max(0.05, look.buttonLineMm)));
    rings.repeat.setScalar(1 / (16 * Math.max(0.05, look.knobLineMm)));
    const buttons = [...PAD_PARTS, ...FN_PARTS, "btn_play"];
    for (const [part, m] of Object.entries(this.mats)) {
      if (part === "shield_cover" || part === "pads_led") continue;
      if (part === "lever_handle") { m.roughness = look.roughness; m.specularIntensity = look.specular; continue; }   // no lines on the handle
      const knob = KNOB_PARTS.includes(part);
      const map = look.lines <= 0 || (knob && !look.knobLines) ? null : knob ? rings : buttons.includes(part) ? horiz : diag;
      if (m.normalMap !== map) { m.normalMap = map; m.needsUpdate = true; }
      m.normalScale.setScalar(look.lines);
      m.roughness = look.roughness;
      m.specularIntensity = look.specular;
    }
  }

  /** Colors per part (tabs included). */
  setColors(colors: Record<string, string>) {
    this.lastColors = colors;
    for (const [part, id] of Object.entries(colors)) {
      const m = this.mats[part];
      if (!m) continue;
      // very bright colors are scaled down to a soft white (hue kept), so white keeps its shading and
      // light gray stays visibly darker than white (same idea as the FM1, a bit gentler)
      m.color.set(this.colorOf.hex(id));
      const peak = Math.max(m.color.r, m.color.g, m.color.b);
      if (peak > 0.72) m.color.multiplyScalar(0.72 / peak);
      const shield = part === "shield_cover";
      const led = part === "pads_led";
      if (led) m.color.lerp(new THREE.Color(1, 1, 1), 0.2);   // LEDs are always a light translucent
      // while the shield is on, the see-through parts under it (LEDs, translucent pads) render as solid: the shield's blur
      // only sees solid parts, and see-through ones were drawn sharp on top of it
      const t = shield || (!this.shieldUp && (led || this.colorOf.translucent(id)));
      if (m.transparent !== t) m.needsUpdate = true;
      m.transparent = t;
      m.opacity = shield ? 0.95 : led ? 0.62 : t ? 0.69 : 1;
      m.depthWrite = !t;
      m.roughness = shield ? 0.4 : led ? 0.12 : this.printLook.roughness;
      if (shield) {
        const tint = m.color.clone();
        m.color.lerp(new THREE.Color(1, 1, 1), 0.1);    // milky plastic tinted by its color (full orange darkened everything, 0.5 washed it out)
        m.attenuationColor.copy(tint).lerp(new THREE.Color(1, 1, 1), 0.2);
        m.emissive.copy(m.color).multiplyScalar(0.1);   // a little glow of its own: brighter, never black  // a touch of its own light so it never reads as black
      }
      m.userData.led = led;
    }
    const bat = this.mats.logo_bat, onShield = this.mats.logo_shield;
    if (bat && onShield) onShield.color.copy(bat.color);   // the shield logo follows the battery logo
    // ...except on the orange shield, where the logo is printed dark gray
    const shieldId = colors.shield_cover ?? this.lastColors.shield_cover;
    if (onShield && shieldId === "TO") onShield.color.set(this.colorOf.hex("DG"));
    this.glow();
  }

  /** Pads only: everything but the 16 pads turns into a gray see-through ghost (the pads are sold on their own). */
  /** "pads" (pads only) or "knobs" (knobs & lever kit): everything else turns into a gray ghost. null: the full case. */
  setOnly(only: "pads" | "knobs" | null) {
    for (const [mesh, mat] of this.origMat) {
      const part = this.partOf.get(mesh) ?? "";
      const keep = only === "pads" ? PAD_PARTS.includes(part) || part === "pads_led"   // the LEDs are part of the pads
        : only === "knobs" ? KNOB_PARTS.includes(part) : true;
      mesh.material = keep ? mat : this.ghost;
    }
  }

  /** Lever + knob or two knobs. A change spins what is on the slots once around, so you see it was swapped. */
  /** The buyer's PO model: knob-top accent color and, if there is a capture, the screen picture.
   *  `screenUrls`: tried in order (po33.jpg, then po33.png...), the first one that loads is used. */
  setDevice(accent: string, screenUrls: string[]) {
    this.accentMat.color.set(accent);
    const key = screenUrls.join("|");
    const show = (t: THREE.Texture | null) => {
      if (this.screenMat.map === t) return;
      this.screenMat.map = t;
      this.screenMat.needsUpdate = true;
      this.screenFade = 0;                     // the new screen lights up from dim (like switching the PO on), no hard cut
    };
    if (this.screens.has(key)) return show(this.screens.get(key) ?? null);
    const tryNext = (i: number) => {
      if (i >= screenUrls.length) { this.screens.set(key, null); return show(null); }   // no capture yet: dark screen
      new THREE.TextureLoader().load(screenUrls[i], (t) => {
        t.flipY = false;                       // GLB UV convention
        t.colorSpace = THREE.SRGBColorSpace;
        this.screens.set(key, t);
        show(t);
      }, undefined, () => tryNext(i + 1));
    };
    tryNext(0);
  }

  /** Load every screen picture ahead, so switching models never waits on a download. */
  preloadScreens(lists: string[][]) {
    for (const urls of lists) {
      const key = urls.join("|");
      if (this.screens.has(key)) continue;
      const tryNext = (i: number) => {
        if (i >= urls.length) { this.screens.set(key, null); return; }
        new THREE.TextureLoader().load(urls[i], (t) => { t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; this.screens.set(key, t); },
          undefined, () => tryNext(i + 1));
      };
      tryNext(0);
    }
  }

  /** Top-level GLB parts that a SKU can show or hide (not the pads and buttons, not the shield or the lever: those have their own rules). */
  optionalParts(): string[] {
    const skip = (n: string) => HIDDEN.test(n) || /^pad_|^btn_/.test(n) || ["LEVER", "KNOB_1", "shield_cover", "device", ...DEVICE_LOOK].includes(n);
    return (this.root?.children ?? []).map((o) => o.name).filter((n) => n && !skip(n));
  }

  /** Show the parts of this model (nodes tagged for other models hide) minus the ones this SKU hides. `borrowed`: parts of
   *  other models this SKU shows anyway (a theme that mixes parts), with everything inside them. */
  setVisibility(model: ModelTag, hidden: string[] = [], borrowed: string[] = []) {
    const top = (o: THREE.Object3D) => { let t = o; while (t.parent && t.parent !== this.root) t = t.parent; return t.name; };
    this.root?.traverse((o) => {
      const tags = tagsOf(o.name);
      if (tags.length) o.visible = tags.includes(model) || borrowed.includes(top(o));
    });
    for (const o of this.root?.children ?? []) {
      if (HIDDEN.test(o.name) || ["LEVER", "KNOB_1", "shield_cover"].includes(o.name)) continue;
      const tags = tagsOf(o.name);
      // a model part shows only on its models (or when borrowed), and the SKU can still hide it
      o.visible = (!tags.length || tags.includes(model) || borrowed.includes(o.name)) && !hidden.includes(o.name);
    }
  }

  /** `shown` false: the knobs are an add-on the buyer left out, so the case has none (the Pocket Operator's own knobs
   *  show). When they come back (or the setup changes) they spin in once. Call after setVisibility. */
  private knobsShown = true;
  private kitShown = false;
  /** `kit`: the knobs & lever kit, the lever on slot 1, a knob on slot 2 and the spare knob (knob1) beside the case. */
  setKnobs(cfg: KnobConfig, shown = true, kit = false) {
    const first = this.knobCfg === null;
    const changed = !first && (this.knobCfg !== cfg || (shown && !this.knobsShown) || kit !== this.kitShown);
    this.knobCfg = cfg;
    this.knobsShown = shown;
    this.kitShown = kit;
    if (this.lever) this.lever.visible = shown && cfg === "LK";
    if (this.knobOn1) {
      this.knobOn1.visible = shown && (cfg === "KK" || kit);
      this.knobOn1.position.copy(this.knobOn1Base);
      if (kit) this.knobOn1.position.add(this.spareOffset);
    }
    const knob = this.root?.getObjectByName("KNOB");
    if (knob) knob.visible = shown;
    if (!changed || !shown || !this.root) return;
    this.spinKnobs();
  }

  /** The knobs on the two slots spin once around (a new case picked, knobs added...). Nothing when they are hidden. */
  spinKnobs() {
    if (!this.root || !this.knobsShown) return;
    const knob = this.root.getObjectByName("KNOB");
    const cfg = this.knobCfg ?? "KK";
    for (const [n, slot] of [[cfg === "LK" ? this.lever : this.knobOn1, 1], [knob, 2]] as [THREE.Object3D | null | undefined, 1 | 2][]) {
      const c = this.slotCenter[slot];
      if (!n || !n.parent || !c || this.spins.some((x) => x.node === n)) continue;
      // spin around the vertical line through the slot's placeholder center (the lever's real axis), in the parent's space
      const inv = new THREE.Matrix4().copy(n.parent.matrixWorld).invert();
      const axis = new THREE.Vector3(0, 1, 0).transformDirection(inv);
      const pivot = c.clone().applyMatrix4(inv);
      this.spins.push({ node: n, q0: n.quaternion.clone(), p0: n.position.clone(), pivot, axis, t: 0 });
    }
  }

  private stepSpins(dt: number) {
    for (const s of this.spins) {
      s.t = Math.min(1, s.t + dt / 0.7);
      const e = s.t < 0.5 ? 4 * s.t ** 3 : 1 - (-2 * s.t + 2) ** 3 / 2;   // ease in-out
      const r = new THREE.Quaternion().setFromAxisAngle(s.axis, s.t >= 1 ? 0 : e * Math.PI * 2);
      s.node.quaternion.copy(r).multiply(s.q0);
      s.node.position.copy(s.p0).sub(s.pivot).applyQuaternion(r).add(s.pivot);
    }
    this.spins = this.spins.filter((s) => s.t < 1);
  }

  select(targets: string[]) {
    this.selected = targets;
    this.editing = targets.length > 0;
    if (this.editing) { this.controls.autoRotate = false; window.clearTimeout(this.resumeTimer); }
  }

  /** Drop the shield onto the case (on) or send it up and away (off). */
  setShield(on: boolean) { this.shieldGoal = on ? 1 : 0; }

  private stepShield() {
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastT) / 1000);
    this.lastT = now;
    this.stepRipple(dt);
    this.stepSpins(dt);
    this.stepDrop(dt);
    this.stepCam(dt);
    if (this.screenFade >= 0) {
      this.screenFade = Math.min(1, this.screenFade + dt / 0.35);
      const k = 0.15 + 0.85 * this.screenFade * this.screenFade;
      if (this.screenMat.map) this.screenMat.color.setScalar(k);
      else this.screenMat.color.set(0x1b201d).multiplyScalar(0.4 + 0.6 * this.screenFade);
      if (this.screenFade >= 1) this.screenFade = -1;
    }
    const sh = this.shieldNode;
    if (!sh) return;
    const coming = this.shieldGoal === 1;
    if (this.shieldT !== this.shieldGoal) {
      this.shieldT = THREE.MathUtils.clamp(this.shieldT + (coming ? 1 : -1) * dt / (coming ? 0.65 : 0.7), 0, 1);
      if (coming && this.shieldT === 1) this.snap();
    }
    const q = this.shieldT;                          // 0 = away, 1 = seated
    let f: number;                                    // how much of the travel is still left
    if (coming) {
      // same as the FM1 faceplate: a fast drop that brakes and almost stops just above the case, a short pause,
      // then the last few mm drift in, speeding up a little into the seat like a magnet, and the click
      const A = 0.22, H = 0.34;
      const rest = Math.min(0.3, 0.006 / this.shieldLen);   // it stops 6 mm above the seat
      if (q < A) f = 1 - (1 - rest) * (1 - Math.pow(1 - q / A, 3));
      else if (q < H) f = rest;
      else f = rest * (1 - Math.pow((q - H) / (1 - H), 1.8));
    } else {
      const u = 1 - q;
      f = u * u * (3 - 2 * u);
    }
    sh.visible = q > 0.001;
    const up = q > 0.001;
    if (up !== this.shieldUp) { this.shieldUp = up; this.setColors(this.lastColors); }
    sh.position.copy(this.shieldBase).addScaledVector(this.shieldLift, f);
    sh.traverse((o) => { o.userData.box = undefined; });
    const m = this.mats.shield_cover;
    if (m) m.opacity = 0.95 * Math.min(1, q * 4);
    const logo = this.mats.logo_shield;   // fades in with the shield
    if (logo) { logo.transparent = q < 1; logo.opacity = Math.min(1, q * 4); }
  }

  /** Editing the keys: glide to a straight top view where the case plastic (FACEPLATE) just fits the canvas from
   *  top to bottom, so the keys are big and easy to hit. Stays there (no spin) until the view is reset or dragged. */
  focusKeys() {
    const fp = this.root?.getObjectByName("FACEPLATE");
    if (!fp) return;
    const box = new THREE.Box3().setFromObject(fp);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const dist = Math.max((size.z * 1.02) / 2 / tan, (size.x * 1.05) / 2 / (tan * this.camera.aspect * (1 - 2 * VIEW_SHIFT))) + size.y / 2;
    const to = center.clone().add(new THREE.Vector3(0, 1, 0.08).normalize().multiplyScalar(dist));
    if (to.distanceTo(this.camera.position) < 0.002 && center.distanceTo(this.controls.target) < 0.002) return;   // already there
    this.controls.autoRotate = false;
    window.clearTimeout(this.resumeTimer);
    this.devFocusDist = 0;
    this.camTween = { from: this.camera.position.clone(), to, ft: this.controls.target.clone(), tt: center, t: 0 };
  }

  /** Like the FM1: the selected part becomes the pivot of the orbit. The camera keeps its angle and distance and slides
   *  with the pivot, so the view does not jump. (Keys use focusKeys: their pivot is the case, so the framing holds.) */
  focusPart(targets: string[]) {
    const want = new Set(targets);
    const box = new THREE.Box3();
    for (const m of this.partMeshes) {
      const t = this.targetOf(this.partOf.get(m)!);
      if (t && want.has(t) && shown(m)) box.union(new THREE.Box3().setFromObject(m));
    }
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3());
    const shift = c.clone().sub(this.controls.target);
    if (shift.length() < 0.0005) return;
    this.devFocusDist = 0;
    this.camTween = { from: this.camera.position.clone(), to: this.camera.position.clone().add(shift), ft: this.controls.target.clone(), tt: c, t: 0 };
  }

  /** A new Pocket Operator picked: keep the current angle, pivot on its screen and come 20% closer, so the change is
   *  seen (picking again while still there does not zoom further). A fixed camera was tried: the jump in angle felt worse. */
  private devFocusDist = 0;   // distance used by the last focusDevice, 0 once the camera moves another way
  focusDevice() {
    const scr = this.root?.getObjectByName("device_screen");
    if (!scr) return;
    const c = new THREE.Box3().setFromObject(scr).getCenter(new THREE.Vector3());
    const dir = this.camera.position.clone().sub(this.controls.target);
    const dist = this.devFocusDist || dir.length() * 0.8;
    this.devFocusDist = dist;
    const to = c.clone().add(dir.normalize().multiplyScalar(dist));
    this.controls.autoRotate = false;
    window.clearTimeout(this.resumeTimer);
    this.camTween = { from: this.camera.position.clone(), to, ft: this.controls.target.clone(), tt: c, t: 0 };
  }

  /** Knobs & lever kit: glide close to the knobs, the lever and the spare knob, from lower than straight above (about 50°)
   *  so their height and shape read. */
  focusKnobs() {
    const box = new THREE.Box3();
    for (const n of ["LEVER", "KNOB", "KNOB_1"]) {
      const o = this.root?.getObjectByName(n);
      if (o && shown(o)) box.union(new THREE.Box3().setFromObject(o));
    }
    if (box.isEmpty()) return;
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const fit = Math.max(size.x * 1.25 / 2 / (tan * this.camera.aspect * (1 - 2 * VIEW_SHIFT)), size.z * 1.6 / 2 / tan);
    const dist = fit + size.y;
    // the view is shifted left for the case (VIEW_SHIFT): aim a bit left of the knobs so they sit in the middle
    center.x -= VIEW_SHIFT * 2 * dist * tan * this.camera.aspect;
    const to = center.clone().add(new THREE.Vector3(0, 1, 0.85).normalize().multiplyScalar(dist));
    this.controls.autoRotate = false;
    window.clearTimeout(this.resumeTimer);
    this.devFocusDist = 0;
    this.camTween = { from: this.camera.position.clone(), to, ft: this.controls.target.clone(), tt: center, t: 0 };
  }

  /** Pads only: glide to a straight top view where the 16 pads fill the view. */
  focusPads() {
    const box = new THREE.Box3();
    for (const m of this.partMeshes) if (PAD_PARTS.includes(this.partOf.get(m) ?? "") && shown(m)) box.union(new THREE.Box3().setFromObject(m));
    if (box.isEmpty()) return;
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const dist = Math.max((size.z * 1.25) / 2 / tan, (size.x * 1.25) / 2 / (tan * this.camera.aspect * (1 - 2 * VIEW_SHIFT))) + size.y / 2;
    const to = center.clone().add(new THREE.Vector3(0, 1, 0.08).normalize().multiplyScalar(dist));
    this.controls.autoRotate = false;
    window.clearTimeout(this.resumeTimer);
    this.devFocusDist = 0;
    this.camTween = { from: this.camera.position.clone(), to, ft: this.controls.target.clone(), tt: center, t: 0 };
  }

  /** Glide the camera back to the start view (a new SKU starts from the same angle). */
  resetView() {
    if (!this.home) return;
    this.controls.autoRotate = false;
    window.clearTimeout(this.resumeTimer);
    this.devFocusDist = 0;
    this.camTween = { from: this.camera.position.clone(), to: this.home.pos.clone(), ft: this.controls.target.clone(), tt: this.home.target.clone(), t: 0 };
  }

  private stepCam(dt: number) {
    const k = this.camTween;
    if (!k) return;
    k.t = Math.min(1, k.t + dt / 0.6);
    const e = k.t < 0.5 ? 4 * k.t ** 3 : 1 - (-2 * k.t + 2) ** 3 / 2;
    this.camera.position.lerpVectors(k.from, k.to, e);
    this.controls.target.lerpVectors(k.ft, k.tt, e);
    if (k.t >= 1) {
      this.camTween = null;
      window.clearTimeout(this.resumeTimer);
    }
  }

  /** A new SKU on top: the whole case drops into frame with the same snap as the shield (brake, pause, click, ring). */
  dropIn() {
    if (!this.root) return;
    this.dropT = 0;
    this.stepDrop(0);
  }

  private stepDrop(dt: number) {
    const r = this.root;
    if (!r || this.dropT < 0) return;
    this.dropT = Math.min(1, this.dropT + dt / 0.65);
    const q = this.dropT, A = 0.22, H = 0.34, dist = 0.06, rest = 0.006 / dist;
    let f: number;
    if (q < A) f = 1 - (1 - rest) * (1 - Math.pow(1 - q / A, 3));
    else if (q < H) f = rest;
    else f = rest * (1 - Math.pow((q - H) / (1 - H), 1.8));
    r.position.y = f * dist;
    r.traverse((o) => { o.userData.box = undefined; });
    if (q >= 1) { this.dropT = -1; r.position.y = 0; this.snap(); }
  }

  /** The click when the shield seats: a tiny synthesized click and thump (same as the FM1), plus the ring. */
  private snap() {
    try {
      unlockAudio();
      const ctx = audio;
      if (!ctx || ctx.state !== "running") throw new Error("audio locked");
      const t0 = ctx.currentTime;
      const n = Math.floor(ctx.sampleRate * 0.035);
      const buf = ctx.createBuffer(1, n, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 5);
      const src = ctx.createBufferSource(); src.buffer = buf;
      const f = ctx.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = 2400; f.Q.value = 0.9;
      const g = ctx.createGain(); g.gain.value = 0.85;
      src.connect(f).connect(g).connect(ctx.destination);
      const o = ctx.createOscillator(); o.type = "sine";
      o.frequency.setValueAtTime(170, t0); o.frequency.exponentialRampToValueAtTime(70, t0 + 0.09);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.5, t0); og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.11);
      o.connect(og).connect(ctx.destination);
      o.start(t0); o.stop(t0 + 0.12);
      src.start(t0);
    } catch { /* no audio: the snap still shows */ }
    this.startRipple();
  }

  /** A light ring in the case outline spreads from under it, like a drop in water, and fades. */
  private startRipple() {
    if (!this.ripple) {
      const box = this.visibleBox();
      const size = box.getSize(new THREE.Vector3());
      const c = box.getCenter(new THREE.Vector3());
      const W = 512, H = Math.round(512 * size.z / size.x);
      const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
      const x = cv.getContext("2d")!;
      const m = 40;
      x.strokeStyle = "#fff"; x.lineWidth = 12; x.shadowColor = "#fff"; x.shadowBlur = 16;
      x.beginPath(); x.roundRect(m, m, W - 2 * m, H - 2 * m, 28); x.stroke();
      const mat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), color: 0xc9cdd4, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide });
      // the drawn rectangle (inside the margin) matches the case outline at scale 1
      this.ripple = new THREE.Mesh(new THREE.PlaneGeometry(size.x * W / (W - 2 * m), size.z * H / (H - 2 * m)), mat);
      this.ripple.rotation.x = -Math.PI / 2;
      this.ripple.position.set(c.x, box.min.y + size.y * 0.05, c.z);
      this.ripple.raycast = () => {};
      this.ripple.visible = false;
      this.scene.add(this.ripple);
    }
    this.rippleT = 0;
  }

  private stepRipple(dt: number) {
    const r = this.ripple;
    if (!r || this.rippleT < 0) return;
    this.rippleT += dt / 0.75;
    const t = Math.min(1, this.rippleT);
    const k = 0.55 + 2.15 * (1 - Math.pow(1 - t, 2.2));   // starts hidden under the case, spreads past its edges
    r.scale.set(k, k, 1);
    (r.material as THREE.MeshBasicMaterial).opacity = 0.85 * Math.pow(1 - t, 2.2);
    r.visible = true;
    if (t >= 1) { this.rippleT = -1; r.visible = false; }
  }

  private glow() {
    for (const [part, m] of Object.entries(this.mats)) {
      if (m.userData.led) m.emissive.copy(m.color).multiplyScalar(0.4);   // LEDs read as lit, softly
      else if (this.hover && this.targetOf(part) === this.hover) m.emissive.copy(m.color).multiplyScalar(0.35).addScalar(0.06);
      else m.emissive.setRGB(0, 0, 0);
    }
  }

  /** Project the box of every mesh of this target to the screen and draw 4 corner brackets around it. */
  private drawBracket(targets: string[], br: Brackets, pad: number) {
    const box = new THREE.Box3();
    if (targets.length) {
      const want = new Set(targets);
      for (const m of this.partMeshes) {
        const t = this.targetOf(this.partOf.get(m)!);
        if (!t || !want.has(t) || !shown(m)) continue;
        box.union(m.userData.box ?? (m.userData.box = new THREE.Box3().setFromObject(m)));
      }
    }
    if (box.isEmpty()) { br.halo.setAttribute("d", ""); br.light.setAttribute("d", ""); return; }
    const w = this.el.clientWidth, h = this.el.clientHeight;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const v = new THREE.Vector3();
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
      v.set(x, y, z).project(this.camera);
      const sx = (v.x * 0.5 + 0.5) * w, sy = (-v.y * 0.5 + 0.5) * h;
      x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
    }
    x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
    const len = Math.max(10, Math.min(38, Math.min(x1 - x0, y1 - y0) * 0.3));
    const dd = `M${x0} ${y0 + len}V${y0}H${x0 + len}M${x1 - len} ${y0}H${x1}V${y0 + len}M${x1} ${y1 - len}V${y1}H${x1 - len}M${x0 + len} ${y1}H${x0}V${y1 - len}`;
    br.halo.setAttribute("d", dd);
    br.light.setAttribute("d", dd);
  }

  private bindPick() {
    const ray = new THREE.Raycaster();
    const cv = this.renderer.domElement;
    let down = { x: 0, y: 0 };
    const hit = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
      // the shield covers the whole front: a click goes to what is under it, the shield only when nothing else is hit
      const live = this.partMeshes.filter((m) => this.targetOf(this.partOf.get(m)!) !== null && shown(m));
      const hits = ray.intersectObjects(live, false);
      const first = hits.find((h) => this.partOf.get(h.object) !== "shield_cover") ?? hits[0];
      // small details (badge letters, masks) are hard to hit exactly: their whole outline box counts as a hit
      // when it is in front of what the ray found
      let best: { part: string; d: number } | null = null;
      const p = new THREE.Vector3();
      for (const m of live) {
        const part = this.partOf.get(m)!;
        if (!this.extraParts.includes(part)) continue;
        const box: THREE.Box3 = m.userData.box ?? (m.userData.box = new THREE.Box3().setFromObject(m));
        if (!ray.ray.intersectBox(box, p)) continue;
        const d = p.distanceTo(ray.ray.origin);
        if ((!first || d <= first.distance + 0.0005) && (!best || d < best.d)) best = { part, d };
      }
      const part = best?.part ?? (first ? this.partOf.get(first.object) : undefined);
      return part ? this.targetOf(part) : null;
    };
    cv.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY }; unlockAudio(); });
    window.addEventListener("pointerdown", unlockAudio, { once: true });   // any first tap on the page (a SKU button, the shield button)
    cv.addEventListener("pointerup", (e) => {
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;   // it was a drag
      this.onPick(hit(e));
    });
    cv.addEventListener("pointermove", (e) => {
      if (e.buttons) return;
      const p = hit(e);
      if (p !== this.hover) {
        this.hover = p;
        cv.style.cursor = p ? "pointer" : "grab";
        this.glow();
        this.onHover(p);
      }
    });
    cv.addEventListener("pointerleave", () => { this.hover = null; this.glow(); this.onHover(null); });
  }

  snapshot(): string {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL("image/png");
  }

  private resize() {
    const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.setViewOffset(w, h, w * VIEW_SHIFT, 0, w, h);   // the case sits left of center (see frame)
    this.camera.updateProjectionMatrix();
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    window.clearTimeout(this.resumeTimer);
    this.resizeObs.disconnect();
    this.controls.dispose();
    Object.values(this.mats).forEach((m) => m.dispose());
    this.ghost.dispose();
    this.deviceMat.dispose();
    this.glossEnv.dispose();
    this.accentMat.dispose();
    this.screenMat.dispose();
    this.screens.forEach((t) => t?.dispose());
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.overlay.remove();
  }
}
