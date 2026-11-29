import { useState } from "react";
import { STORE_MODE } from "@/data/storeMode.ts";
import { OrderCopiedModal } from "@/components/ui/OrderCopiedModal.tsx";

interface CodeOutputProps {
  code: string;
  onExportImage: () => void;
  onAddToCart?: () => void;
  editMode?: boolean;
}

export function CodeOutput({ code, onExportImage, onAddToCart, editMode }: CodeOutputProps) {
  const cartDisabled = !STORE_MODE.cartEnabled;
  const [copied, setCopied] = useState(false);
  const [added, setAdded] = useState(false);
  const [thanks, setThanks] = useState(false);
  const [copyOk, setCopyOk] = useState(true);

  const handleAddToCart = () => {
    onAddToCart?.();
    setAdded(true);
    setTimeout(() => setAdded(false), 1500);
  };

  // Split "AA_BB_CC_DD/EE_FF_GG_HH/..." into lines. A 3D Kustomizer code has a block after the pads ("|PK1|..."):
  // it goes on its own line, and gets no "/" (a slash there would break its checksum).
  const bar = code.indexOf("|");
  const pads = bar < 0 ? code : code.slice(0, bar);
  const tail = bar < 0 ? "" : code.slice(bar);
  const lines = pads.split("/");

  const handleCopy = async () => {
    const multiline = lines.map((l) => l + "/").join("\n") + (tail ? `\n${tail}` : "");
    let ok = false;
    try {
      await navigator.clipboard.writeText(multiline);
      ok = true;
    } catch {
      // Fallback: single-line with /
      try { await navigator.clipboard.writeText(code); ok = true; } catch { /* blocked: the dialog shows the code */ }
    }
    setCopied(ok);
    if (ok) setTimeout(() => setCopied(false), 2000);
    setCopyOk(ok);
    setThanks(true);   // always open the dialog: it also shows the code for a manual copy
  };

  return (
    <div className="bg-surface-card border border-border rounded-xl p-4">
      <h2 className="ks text-2xl text-text-primary mb-2">ORDER CODE</h2>
      <div className="flex flex-col sm:flex-row gap-2">
        <code className="flex-1 font-mono text-base text-accent bg-surface p-3 rounded-lg
                         border border-border leading-relaxed">
          {lines.map((line, i) => (
            <span key={i} className="block">{line}</span>
          ))}
          {tail && <span className="block break-all text-text-secondary text-sm">{tail}</span>}
        </code>
        <div className="flex sm:flex-col gap-2">
          <button
            onClick={handleCopy}
            className="flex-1 sm:flex-none px-4 py-2 bg-accent text-surface font-medium rounded-lg
                       hover:bg-accent-hover transition-colors whitespace-nowrap cursor-pointer"
          >
            {copied ? "Copied!" : "Copy"}
          </button>
          <button
            onClick={onExportImage}
            className="flex-1 sm:flex-none px-4 py-2 bg-surface-elevated border border-border text-text-primary
                       font-medium rounded-lg hover:bg-surface-hover transition-colors
                       whitespace-nowrap cursor-pointer"
          >
            Save Image
          </button>
          {onAddToCart && (
            <button
              onClick={handleAddToCart}
              disabled={cartDisabled}
              title={cartDisabled ? "Checkout is on Etsy right now — copy your code and order there." : undefined}
              className={`flex-1 sm:flex-none px-4 py-2 font-medium rounded-lg transition-colors
                         whitespace-nowrap flex items-center justify-center gap-2
                         ${cartDisabled
                           ? "bg-surface-elevated border border-border text-text-muted opacity-50 cursor-not-allowed"
                           : added
                           ? "bg-green-500/20 text-green-400 cursor-pointer"
                           : "bg-accent text-[#0f0f0f] hover:bg-accent-hover cursor-pointer"
                         }`}
            >
              {added ? (editMode ? "Updated ✓" : "Added ✓") : (
                <><img src="/add-to-bag_blue.png" alt="" className="w-5 h-5 object-contain" /> {editMode ? "Update Cart" : "Add to Cart"}</>
              )}
            </button>
          )}
        </div>
      </div>
      {thanks && <OrderCopiedModal code={lines.join("/\n") + (tail ? `\n${tail}` : "")} copied={copyOk} onSaveImage={onExportImage} onClose={() => setThanks(false)} />}
    </div>
  );
}