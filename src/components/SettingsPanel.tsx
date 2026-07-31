"use client";

// Spec 012 — settings panel (F1). A small, owned popover (NF1: zero deps) that
// anchors under the utility cluster's gear and edits cycle lengths, long-break
// frequency, auto-pause, and soundscape volume. Muted and boring by design
// (NF3): dense rows, no animation beyond a fade, closes on click-outside,
// Escape, or the ✕.

import { useEffect, useRef, useState } from "react";
import { Minus, Plus, Settings, Volume2, VolumeX, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { clampDurationMs, msToMinutes, minutesToMs, DURATION_LIMITS } from "@/lib/timer/settings";
import { LONG_BREAK_EVERY_MIN, LONG_BREAK_EVERY_MAX } from "@/lib/timer/settings";
import type { Durations } from "@/lib/timer/machine";
import type { Prefs } from "@/lib/storage";

type DurationKey = "focusMs" | "breakMs" | "longBreakMs";

const DURATION_LABEL: Record<DurationKey, string> = {
  focusMs: "Focus",
  breakMs: "Short break",
  longBreakMs: "Long break",
};

interface Props {
  prefs: Prefs;
  onSave: (patch: Partial<Prefs>) => void;
}

function Row({ label, children, labelClassName }: { label: string; children: React.ReactNode; labelClassName?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <span className={cn("shrink-0 text-xs uppercase tracking-[0.2em] text-muted-foreground", labelClassName)}>{label}</span>
      <div className="flex min-w-0 items-center gap-2">{children}</div>
    </div>
  );
}

function Stepper({
  value,
  min,
  max,
  onChange,
  label,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  label: string;
}) {
  const step = (delta: number) => onChange(Math.min(max, Math.max(min, value + delta)));
  const btn = "grid size-6 place-items-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground";
  return (
    <div className="flex items-center gap-1.5" role="group" aria-label={label}>
      <button type="button" aria-label={`Decrease ${label}`} className={btn} onClick={() => step(-1)}>
        <Minus className="size-3" />
      </button>
      <span className="w-10 text-center font-timer text-sm tabular-nums text-foreground">{value}</span>
      <button type="button" aria-label={`Increase ${label}`} className={btn} onClick={() => step(1)}>
        <Plus className="size-3" />
      </button>
    </div>
  );
}

export function SettingsPanel({ prefs, onSave }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // Close on click-outside or Escape (F1). The root is the popover itself, so
  // clicks inside are ignored via contains().
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const setDuration = (key: DurationKey, minutes: number) => {
    const ms = clampDurationMs(minutesToMs(minutes), key);
    onSave({ durations: { ...(prefs.durations ?? {}), [key]: ms } });
  };

  const volume = prefs.scapeVolume ?? 1;

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        aria-label="Open settings"
        title="Settings"
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "text-muted-foreground transition-colors hover:text-foreground",
          open && "text-foreground",
        )}
      >
        <Settings className="size-3.5" />
      </button>

      {open && (
        <div className="absolute right-0 top-8 z-50 w-72 rounded-xl border border-border bg-background/95 p-4 shadow-lg backdrop-blur">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-timer text-[11px] uppercase tracking-[0.3em] text-muted-foreground">Settings</h2>
            <button type="button" aria-label="Close settings" className="text-muted-foreground transition-colors hover:text-foreground" onClick={() => setOpen(false)}>
              <X className="size-3.5" />
            </button>
          </div>

          {/* Cycle */}
          <div className="mb-3 border-b border-border pb-3">
            <h3 className="mb-1 text-[10px] uppercase tracking-[0.25em] text-muted-foreground/70">Cycle (min)</h3>
            {(Object.keys(DURATION_LABEL) as DurationKey[]).map((key) => {
              const v = msToMinutes(prefs.durations?.[key] ?? 0);
              return (
                <Row key={key} label={DURATION_LABEL[key]}>
                  <Stepper
                    value={v}
                    min={DURATION_LIMITS[key].min}
                    max={DURATION_LIMITS[key].max}
                    onChange={(n) => setDuration(key, n)}
                    label={DURATION_LABEL[key]}
                  />
                </Row>
              );
            })}
            <Row label="Long break every" labelClassName="tracking-[0.12em]">
              <Stepper
                value={prefs.longBreakEvery ?? 4}
                min={LONG_BREAK_EVERY_MIN}
                max={LONG_BREAK_EVERY_MAX}
                onChange={(n) => onSave({ longBreakEvery: n })}
                label="Long break frequency"
              />
            </Row>
          </div>

          {/* Behavior */}
          <div className="mb-3 border-b border-border pb-3">
            <Row label="Auto-pause">
              <button
                type="button"
                role="switch"
                aria-checked={prefs.autoPause !== false}
                aria-label="Auto-pause when away"
                onClick={() => onSave({ autoPause: prefs.autoPause === false })}
                className={cn(
                  "relative h-5 w-9 shrink-0 cursor-pointer rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-focus",
                  prefs.autoPause !== false
                    ? "border-accent-focus bg-accent-focus/40"
                    : "border-border bg-foreground/10 hover:bg-foreground/15",
                )}
              >
                <span
                  className={cn(
                    "absolute left-0.5 top-0.5 size-3.5 rounded-full bg-foreground transition-transform",
                    prefs.autoPause !== false ? "translate-x-4" : "translate-x-0",
                  )}
                />
              </button>
            </Row>
          </div>

          {/* Sound */}
          <div>
            <Row label={volume === 0 ? "Muted" : "Volume"}>
              {volume === 0 ? (
                <VolumeX className="size-3.5 shrink-0 text-muted-foreground" />
              ) : (
                <Volume2 className="size-3.5 shrink-0 text-muted-foreground" />
              )}
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(volume * 100)}
                aria-label="Soundscape volume"
                onChange={(e) => onSave({ scapeVolume: Number(e.target.value) / 100 })}
                className="min-w-0 flex-1 cursor-pointer accent-foreground"
              />
              <span className="w-8 shrink-0 text-right font-timer text-xs tabular-nums text-muted-foreground">{Math.round(volume * 100)}%</span>
            </Row>
          </div>
        </div>
      )}
    </div>
  );
}
