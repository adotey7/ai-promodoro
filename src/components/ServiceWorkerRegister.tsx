"use client";

// spec 007 F1 — registers the offline shell / SW-held cue worker once per load.
// Renders nothing; a useEffect-only leaf so the route bundle stays tiny.

import { useEffect } from "react";
import { registerSw } from "@/lib/sw";

export function ServiceWorkerRegister() {
  useEffect(() => {
    // Dev-mode HMR fights a caching SW (stale chunks). The feature targets the
    // deployed app: dogfood it with `bun run build && bun start`.
    if (process.env.NODE_ENV !== "production") return;
    void registerSw();
  }, []);
  return null;
}
