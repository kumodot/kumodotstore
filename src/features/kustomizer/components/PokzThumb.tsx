import { parseFormattedCode } from "../utils/colorSystem.ts";
import { PokzSilhouette, type PokzLook } from "./PokzSilhouette.tsx";

/** Filmstrip thumbnail for a POKZ theme: the layered silhouette in this theme's colors. */
/** `bare`: no dark backdrop of its own (the card behind it shows through). */
/** `look`: the case colors of the 3D Kustomizer's current SKU (else the dark default case). */
export function PokzThumb({ code, bare = false, look }: { code: string; bare?: boolean; look?: PokzLook }) {
  return <PokzSilhouette ids={parseFormattedCode(code.split("|")[0])} className="w-full h-full" bare={bare} look={look} />;
}
