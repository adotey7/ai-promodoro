import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerSw, swCancelCue, swScheduleCue } from "./sw";

// ---------------------------------------------------------------------------
// Client bridge (src/lib/sw.ts) — spec 007 test list #1–#3
// ---------------------------------------------------------------------------

describe("sw bridge — guards", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("no-ops cleanly when there is no window (node)", () => {
    expect(() => registerSw()).not.toThrow();
    expect(() => swScheduleCue("focus", Date.now())).not.toThrow();
    expect(() => swCancelCue()).not.toThrow();
    expect(() => swCancelCue(Date.now())).not.toThrow();
  });

  it("no-ops cleanly when serviceWorker is absent", async () => {
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("navigator", {});
    await expect(registerSw()).resolves.toBeUndefined();
    expect(() => swScheduleCue("focus", Date.now())).not.toThrow();
  });
});

describe("sw bridge — registration", () => {
  afterEach(() => vi.unstubAllGlobals());

  function stubSw(active = { postMessage: vi.fn() }) {
    const register = vi.fn().mockResolvedValue({ active });
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("navigator", { serviceWorker: { register, ready: Promise.resolve({ active }) } });
    return { register, active };
  }

  it("registers /sw.js at root scope with updateViaCache none", async () => {
    const { register } = stubSw();
    await registerSw();
    expect(register).toHaveBeenCalledWith("/sw.js", { scope: "/", updateViaCache: "none" });
  });

  it("swallows registration errors", async () => {
    const register = vi.fn().mockRejectedValue(new Error("boom"));
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("navigator", { serviceWorker: { register } });
    await expect(registerSw()).resolves.toBeUndefined();
  });
});

describe("sw bridge — cue messages (F3/F4)", () => {
  afterEach(() => vi.unstubAllGlobals());

  async function postOnReady(): Promise<{ postMessage: ReturnType<typeof vi.fn> }> {
    const postMessage = vi.fn();
    const active = { postMessage };
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("navigator", {
      serviceWorker: { register: vi.fn().mockResolvedValue({ active }), ready: Promise.resolve({ active }) },
    });
    await Promise.resolve(); // let the ready.then(...) microtask run
    await Promise.resolve();
    return { postMessage };
  }

  it("schedule posts copy from cueText and the interval's end time", async () => {
    const endsAt = Date.now() + 25 * 60 * 1000;
    const { postMessage } = await postOnReady();
    swScheduleCue("focus", endsAt);
    await Promise.resolve();
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ action: "schedule", endsAt, title: "focus done", body: expect.any(String) }),
    );
  });

  it("cancel without an end time clears everything", async () => {
    const { postMessage } = await postOnReady();
    swCancelCue();
    await Promise.resolve();
    expect(postMessage).toHaveBeenCalledWith({ action: "cancel" });
  });

  it("cancel with an end time clears just that cue", async () => {
    const endsAt = Date.now() + 5 * 60 * 1000;
    const { postMessage } = await postOnReady();
    swCancelCue(endsAt);
    await Promise.resolve();
    expect(postMessage).toHaveBeenCalledWith({ action: "cancel", endsAt });
  });

  it("postMessage failures are silent", async () => {
    const postMessage = vi.fn().mockImplementation(() => {
      throw new Error("controller gone");
    });
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("navigator", {
      serviceWorker: { register: vi.fn(), ready: Promise.resolve({ active: { postMessage } }) },
    });
    expect(() => swScheduleCue("focus", Date.now())).not.toThrow();
    await Promise.resolve();
    await Promise.resolve();
  });
});

// ---------------------------------------------------------------------------
// Service worker (public/sw.js) — protocol + de-dup (spec 007 test list #4–#6)
// The worker is a classic script; run it in a VM with a stubbed `self`.
// ---------------------------------------------------------------------------

const SW_SOURCE = readFileSync(join(process.cwd(), "public", "sw.js"), "utf8");

interface SwHarness {
  self: Record<string, any>;
  listeners: Record<string, Array<(event: any) => void>>;
  cacheStore: Map<string, Response>;
  matchAll: ReturnType<typeof vi.fn>;
  showNotification: ReturnType<typeof vi.fn>;
}

function loadSw(): SwHarness {
  const listeners: SwHarness["listeners"] = {};
  const matchAll = vi.fn().mockResolvedValue([]);
  const showNotification = vi.fn().mockResolvedValue(undefined);
  const cacheStore = new Map<string, Response>();
  const cache = {
    addAll: vi.fn(async (urls: string[]) => {
      for (const u of urls) cacheStore.set(String(u), new Response(""));
    }),
    put: vi.fn(async (req: Request | string, res: Response) => {
      cacheStore.set(typeof req === "string" ? req : req.url, res);
    }),
    match: vi.fn(async (req: Request | string) => cacheStore.get(typeof req === "string" ? req : req.url)),
  };
  const self = {
    addEventListener: (type: string, fn: (event: any) => void) => {
      (listeners[type] ??= []).push(fn);
    },
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn(), matchAll },
    registration: { showNotification },
    location: { origin: "https://example.test" },
  };
  const caches = {
    open: vi.fn(async () => cache),
    keys: vi.fn(async () => [...cacheStore.keys()]),
    delete: vi.fn(async () => true),
  };
  vm.runInNewContext(SW_SOURCE, { self, caches, URL, Response, Map, setTimeout, clearTimeout, console }, { timeout: 5_000 });
  return { self, listeners, cacheStore, matchAll, showNotification };
}

function waitUntil(event: any): Promise<any> {
  const p = event.waitUntil.mock.results[0]?.value ?? event.waitUntil;
  return Promise.resolve(p);
}

function messageEvent(data: unknown) {
  const waitUntil = vi.fn((p: Promise<any>) => p);
  return { data, waitUntil };
}

function dispatchMessage(h: SwHarness, data: unknown): Promise<any> {
  const event = messageEvent(data);
  h.listeners.message[0](event);
  return waitUntil(event);
}

describe("public/sw.js — listener surface", () => {
  it("registers install, activate, fetch, message and notificationclick", () => {
    const h = loadSw();
    for (const type of ["install", "activate", "fetch", "message", "notificationclick"]) {
      expect(h.listeners[type]).toHaveLength(1);
    }
  });
});

describe("public/sw.js — SW-held cue (F3)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("notifies once the end time passes, with the replace tag", async () => {
    const h = loadSw();
    const now = Date.now();
    const endsAt = now + 1000;
    const cue = dispatchMessage(h, { action: "schedule", endsAt, title: "focus done", body: "time for a break" });

    vi.advanceTimersByTime(999);
    await Promise.resolve();
    expect(h.showNotification).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    await cue; // resolves once fireCue finishes
    expect(h.showNotification).toHaveBeenCalledTimes(1);
    expect(h.showNotification).toHaveBeenCalledWith("focus done", {
      body: "time for a break",
      tag: "ai-pomodoro-cue",
    });
  });

  it("suppresses the notification while a window client is visible (D2)", async () => {
    const h = loadSw();
    h.matchAll.mockResolvedValue([{ visibilityState: "visible" }]);
    const cue = dispatchMessage(h, { action: "schedule", endsAt: Date.now() + 1000, title: "t", body: "b" });
    vi.advanceTimersByTime(1000);
    await cue;
    expect(h.showNotification).not.toHaveBeenCalled();
  });

  it("re-scheduling the same end time replaces the pending cue", async () => {
    const h = loadSw();
    const endsAt = Date.now() + 1000;
    const first = dispatchMessage(h, { action: "schedule", endsAt, title: "first", body: "a" });
    const second = dispatchMessage(h, { action: "schedule", endsAt, title: "second", body: "b" });
    vi.advanceTimersByTime(1000);
    await Promise.all([first, second]);
    expect(h.showNotification).toHaveBeenCalledTimes(1);
    expect(h.showNotification).toHaveBeenCalledWith("second", expect.anything());
  });
});

describe("public/sw.js — cancels (F4)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("cancel by end time silences just that cue", async () => {
    const h = loadSw();
    const endsAt = Date.now() + 1000;
    const cue = dispatchMessage(h, { action: "schedule", endsAt, title: "t", body: "b" });
    dispatchMessage(h, { action: "cancel", endsAt });
    await cue; // cancel resolves the pending schedule promise
    vi.advanceTimersByTime(2000);
    await Promise.resolve();
    expect(h.showNotification).not.toHaveBeenCalled();
  });

  it("cancel without an end time clears every pending cue", async () => {
    const h = loadSw();
    const now = Date.now();
    const c1 = dispatchMessage(h, { action: "schedule", endsAt: now + 1000, title: "t1", body: "a" });
    const c2 = dispatchMessage(h, { action: "schedule", endsAt: now + 2000, title: "t2", body: "b" });
    dispatchMessage(h, { action: "cancel" });
    await Promise.all([c1, c2]);
    vi.advanceTimersByTime(5000);
    await Promise.resolve();
    expect(h.showNotification).not.toHaveBeenCalled();
  });
});
