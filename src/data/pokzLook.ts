// Print-lines look of the Pocket Operator 3D Kustomizer, set in the Store Studio (3D Kustomizer, Studio panel, PRINT LOOK).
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

export const POKZ_PRINT_LOOK: PrintLook = {"lines":0.1,"caseLineMm":0.6,"buttonLineMm":0.2,"knobLines":true,"knobLineMm":0.3,"roughness":0.48,"specular":0.385};
