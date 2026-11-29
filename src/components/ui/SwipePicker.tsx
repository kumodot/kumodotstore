import { useEffect, useRef, type ReactNode } from "react";

// A short row of choices with an orange arrow on each side: shows `visible` items around the picked one, the arrows
// (or a sideways swipe on the row) step to the previous / next item, tapping an item picks it. Used by the device
// pickers of the Kustomizers (Pocket Operator model, FM1 device color) so a drawer never covers the whole 3D view.
export function SwipePicker<T>({ items, current, onPick, render, visible = 3, keyOf, arrows = true }: {
  items: readonly T[];
  current: number;                       // index of the picked item
  onPick: (index: number) => void;
  render: (item: T, picked: boolean) => ReactNode;
  visible?: number;
  keyOf: (item: T) => string;
  arrows?: boolean;                      // false when the arrows live somewhere else (the POKZ model tab)
}) {
  const n = items.length;
  const startX = useRef(0);
  const swiped = useRef(false);
  const lastDir = useRef(0);
  const row = useRef<HTMLDivElement>(null);
  const step = (dir: number) => { lastDir.current = dir; onPick((current + dir + n) % n); };
  const pick = (i: number) => { lastDir.current = i === current ? 0 : ((i - current + n) % n) <= n / 2 ? 1 : -1; onPick(i); };
  // a short slide from the side the new item came from, so the change reads as a move and not a jump
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const d = lastDir.current;
    if (!d || !row.current?.animate) return;
    row.current.animate([{ transform: `translateX(${d * 28}px)`, opacity: 0.35 }, { transform: "translateX(0)", opacity: 1 }],
      { duration: 220, easing: "cubic-bezier(.2,.8,.2,1)" });
  }, [current]);
  // the window of items around the picked one (wraps around the ends)
  const half = Math.floor(Math.min(visible, n) / 2);
  const shown = Array.from({ length: Math.min(visible, n) }, (_, i) => (current - half + i + n) % n);
  const arrow = "shrink-0 w-8 h-8 flex items-center justify-center text-accent text-2xl font-bold leading-none hover:text-white active:scale-90 transition cursor-pointer select-none";
  return (
    <div
      className="flex items-center justify-center gap-1 touch-pan-y select-none"
      onPointerDown={(e) => { startX.current = e.clientX; swiped.current = false; }}
      onPointerUp={(e) => {
        const dx = e.clientX - startX.current;
        if (Math.abs(dx) > 30) { swiped.current = true; step(dx < 0 ? 1 : -1); }
      }}
      onClickCapture={(e) => { if (swiped.current) { swiped.current = false; e.stopPropagation(); e.preventDefault(); } }}
    >
      {arrows && <button type="button" aria-label="Previous" className={arrow} onClick={() => step(-1)}>‹</button>}
      <div ref={row} className="flex items-center justify-center gap-1.5 min-w-0">
        {shown.map((i) => (
          <button type="button" key={keyOf(items[i])} onClick={() => pick(i)} className="min-w-0 cursor-pointer">
            {render(items[i], i === current)}
          </button>
        ))}
      </div>
      {arrows && <button type="button" aria-label="Next" className={arrow} onClick={() => step(1)}>›</button>}
    </div>
  );
}
