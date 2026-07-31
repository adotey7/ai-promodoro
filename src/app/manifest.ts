import type { MetadataRoute } from "next";

// Spec 005 F5: installable PWA shell. No service worker (D3) — the manifest +
// icons alone make the app installable; every reload is a fresh load.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "AI Pomodoro",
    short_name: "Pomodoro",
    description: "An AI focus companion that plans with you and learns how you work",
    start_url: "/",
    display: "standalone",
    background_color: "#000000",
    // Keep the splash/install chrome dark — the timer is a dark-first app and
    // the icon itself is dark. The in-page theme color is handled in layout.tsx.
    theme_color: "#000000",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
