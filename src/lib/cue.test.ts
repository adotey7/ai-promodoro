import { afterEach, describe, expect, it, vi } from "vitest";
import { chime, cueText, notifyCompletion, requestNotifyPermission, unlockAudio } from "./cue";

describe("cueText — spec 005 test list #1", () => {
  it("maps each finished phase to cue copy", () => {
    expect(cueText("focus").title).toBe("focus done");
    expect(cueText("focus").body).toContain("break");
    expect(cueText("break").title).toBe("break over");
    expect(cueText("break").body).toContain("focus");
    expect(cueText("long-break").title).toBe("long break over");
  });
});

describe("guards — node has no window/AudioContext/Notification (#2)", () => {
  it("everything no-ops cleanly without browser APIs", () => {
    expect(() => unlockAudio()).not.toThrow();
    expect(() => chime()).not.toThrow();
    expect(() => notifyCompletion("focus")).not.toThrow();
    expect(() => requestNotifyPermission()).not.toThrow();
  });
});

describe("notifyCompletion permission states (#2)", () => {
  afterEach(() => vi.unstubAllGlobals());

  function stubNotification(permission: NotificationPermission) {
    const ctor = vi.fn();
    vi.stubGlobal("window", globalThis); // satisfy the window guard
    vi.stubGlobal(
      "Notification",
      Object.assign(ctor, { permission, requestPermission: vi.fn() }),
    );
    return ctor;
  }

  it("does not construct a notification unless granted", () => {
    const denied = stubNotification("denied");
    notifyCompletion("focus");
    expect(denied).not.toHaveBeenCalled();

    const def = stubNotification("default");
    notifyCompletion("break");
    expect(def).not.toHaveBeenCalled();
  });

  it("constructs with cue copy and a replace tag when granted", () => {
    const granted = stubNotification("granted");
    notifyCompletion("focus");
    expect(granted).toHaveBeenCalledWith("focus done", expect.objectContaining({ tag: "ai-pomodoro-cue" }));
  });
});

describe("requestNotifyPermission — once per session, only when undecided (#3)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks exactly once and only when permission is default", async () => {
    const requestPermission = vi.fn().mockResolvedValue("granted");
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("Notification", { permission: "default", requestPermission });

    requestNotifyPermission();
    expect(requestPermission).toHaveBeenCalledTimes(1);
    requestNotifyPermission();
    expect(requestPermission).toHaveBeenCalledTimes(1); // never re-asks
  });

  it("never asks when already granted or denied", () => {
    for (const permission of ["granted", "denied"] as const) {
      vi.unstubAllGlobals();
      const requestPermission = vi.fn();
      vi.stubGlobal("window", globalThis);
      vi.stubGlobal("Notification", { permission, requestPermission });
      requestNotifyPermission();
      expect(requestPermission).not.toHaveBeenCalled();
    }
  });
});
