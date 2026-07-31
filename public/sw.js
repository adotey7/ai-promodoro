// public/sw.js — spec 007: offline app shell + SW-held completion cues.
// Hand-rolled, zero dependencies, classic script (no ES modules).
//
// Responsibilities:
//   - Cache the app shell so a reload works offline (F2). Navigation is
//     network-first with a cached-shell fallback (D3); hashed /_next/static/*
//     assets (fonts, JS/CSS chunks) are cache-first with background refresh.
//   - Hold a completion-cue timer so a suspended/backgrounded tab still
//     notifies the user (F3). The page schedules/cancels it via postMessage.
//   - De-dup (F4/D2): never notify while a window client is visible (the page
//     fires its own in-page cue, spec 005), and honour page-issued cancels.
//
// The cache name is the deploy version: bump it to drop stale shells (F2/D3).

const CACHE_VERSION = "ai-pomodoro-v1";
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const STATIC_CACHE = `${CACHE_VERSION}-static`;

// Stable, un-hashed assets known at author time. Hashed /_next/static/* URLs are
// unknown until build, so they're populated at runtime by the fetch handlers.
const PRECACHE_URLS = ["/manifest.webmanifest", "/icon-192.png", "/icon-512.png"];

// --- Install / activate ------------------------------------------------------

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
      .catch(() => {
        // A failed precache is not fatal (F6): the runtime fetch handlers fill
        // the caches as the user browses, so the app still works offline.
      }),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL_CACHE && k !== STATIC_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// --- Fetch: offline app shell (F2) ------------------------------------------

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // AI/Turnstile/etc — never intercept

  if (req.mode === "navigate") {
    event.respondWith(networkFirstNavigation(req));
    return;
  }

  const path = url.pathname;
  if (path.startsWith("/_next/static/")) {
    event.respondWith(staleWhileRevalidate(req, STATIC_CACHE));
    return;
  }
  if (PRECACHE_URLS.includes(path)) {
    event.respondWith(staleWhileRevalidate(req, SHELL_CACHE));
    return;
  }
  // Everything else (API routes, /sw.js, unknown) → plain network.
});

// D3: network-first navigation. Offline → the most recent successful shell, so a
// flaky connection never locks the user into a stale UI.
async function networkFirstNavigation(req) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const fresh = await fetch(req);
    if (fresh.ok) {
      await cache.put(req, fresh.clone());
      await cache.put("/", fresh.clone()); // canonical root fallback
      return fresh;
    }
    throw new Error(`navigation failed: ${fresh.status}`);
  } catch {
    const hit = (await cache.match(req)) || (await cache.match("/"));
    if (hit) return hit;
    return new Response("You're offline and this page isn't cached yet.", {
      status: 503,
      headers: { "Content-Type": "text/plain" },
    });
  }
}

// Cache-first with background refresh — immutable hashed assets are served
// instantly from cache while the network silently refreshes them in the background.
async function staleWhileRevalidate(req, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(req);
  const fresh = fetch(req)
    .then((res) => {
      if (res.ok) void cache.put(req, res.clone());
      return res;
    })
    .catch(() => undefined);
  return cached || fresh;
}

// --- SW-held completion cue (F3/F4) ------------------------------------------

const pendingCues = new Map(); // endsAt → { timer, resolve }

self.addEventListener("message", (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== "object") return;
  if (msg.action === "schedule" && typeof msg.endsAt === "number") {
    // waitUntil keeps the SW alive until the cue fires (or is cancelled).
    event.waitUntil(
      scheduleCue({ endsAt: msg.endsAt, title: msg.title, body: msg.body }),
    );
  } else if (msg.action === "cancel") {
    cancelCue(typeof msg.endsAt === "number" ? msg.endsAt : null);
  }
});

function scheduleCue(cue) {
  // One cue per end time: a re-schedule replaces the pending one.
  cancelCue(cue.endsAt);
  return new Promise((resolve) => {
    const delay = Math.max(0, cue.endsAt - Date.now());
    const timer = setTimeout(() => {
      pendingCues.delete(cue.endsAt);
      fireCue(cue).finally(resolve);
    }, delay);
    pendingCues.set(cue.endsAt, { timer, resolve });
  });
}

function cancelCue(endsAt) {
  if (endsAt == null) {
    for (const p of pendingCues.values()) {
      clearTimeout(p.timer);
      p.resolve();
    }
    pendingCues.clear();
    return;
  }
  const p = pendingCues.get(endsAt);
  if (!p) return;
  clearTimeout(p.timer);
  pendingCues.delete(endsAt);
  p.resolve();
}

async function fireCue(cue) {
  try {
    // D2: if any window is visible, the page is running and will fire its own
    // in-page cue (spec 005) — suppress to avoid doubles.
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (windows.some((c) => c.visibilityState === "visible")) return;
    await self.registration.showNotification(cue.title, {
      body: cue.body,
      tag: "ai-pomodoro-cue", // replace, don't stack (spec 005 tag discipline)
    });
  } catch {
    // delivery is a nicety — never an error the page can see (N4)
  }
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((windows) => {
        for (const w of windows) {
          if ("focus" in w) {
            w.focus();
            return;
          }
        }
        return self.clients.openWindow("/");
      }),
  );
});
