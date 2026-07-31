"use client";

// InterruptionPicker (spec 008 F1/F2) — one quiet tap, never a modal. A ghost
// button appears only while a focus interval runs; clicking opens a compact
// inline picker of six fixed types. A tap on a type records via the storage
// seam and the picker closes. The timer keeps running, untouched (NF1).

import { useEffect, useRef, useState } from "react";
import { CircleDashed } from "lucide-react";
import { Button } from "@/components/ui/button";
import { INTERRUPTION_TYPES, recordInterruption, type InterruptionType } from "@/lib/interruptions/model";

// F2: picker gives up on its own after ~6s of idle (one tap records anyway).
const IDLE_MS = 6_000;

interface Props {
  /** The running focus interval's `intervalStartedAt` (F3). Null = no focus running. */
  focusStartedAt: number | null;
}

export function InterruptionPicker({ focusStartedAt }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // F2: `D` during focus opens (or closes) the picker. Don't hijack typing in
  // an input/textarea — the dock's chat composer must keep its D.
  useEffect(() => {
    if (focusStartedAt === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "d" || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = document.activeElement;
      if (
        el &&
        (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || (el instanceof HTMLElement && el.isContentEditable))
      )
        return;
      setOpen((o) => !o);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focusStartedAt]);

  // F2: outside-click closes.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [open]);

  // F2: ~6s idle closes.
  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => setOpen(false), IDLE_MS);
    return () => window.clearTimeout(t);
  }, [open]);

  function pick(type: InterruptionType) {
    // F3: written immediately — crash-safe, nothing lost on tab close.
    if (focusStartedAt !== null) recordInterruption(type, focusStartedAt, Date.now());
    setOpen(false);
  }

  return (
    <div ref={rootRef} className="group relative">
      {/* Hover/focus tooltip: the icon alone is ambiguous, so hovering names
          the action. Transient only — no permanent chrome (NF4). */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute bottom-full left-1/2 mb-2 -translate-x-1/2 whitespace-nowrap rounded-md border border-border bg-background px-2 py-1 font-timer text-[10px] uppercase tracking-[0.2em] text-muted-foreground shadow-sm transition-opacity duration-150 ${
          open ? "opacity-0" : "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
        }`}
      >
        log a distraction
      </span>

      <Button
        variant="ghost"
        size="icon"
        aria-label="log a distraction"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <CircleDashed className="size-4" />
      </Button>

      {open && (
        <div
          role="menu"
          aria-label="log a distraction"
          className="absolute bottom-full right-0 mb-2 flex flex-col gap-1 rounded-xl border border-border bg-background/95 px-2 py-1.5 shadow-sm backdrop-blur"
        >
          <span className="px-1 font-timer text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
            what pulled you away?
          </span>
          <div className="flex items-center gap-0.5">
            {INTERRUPTION_TYPES.map((t) => (
              <button
                key={t}
                role="menuitem"
                onClick={() => pick(t)}
                className="rounded-full px-2 py-1 font-timer text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
