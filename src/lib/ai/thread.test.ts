import { describe, expect, it } from "vitest";
import {
  estimateMinutes,
  latestProposalIndex,
  MAX_TRANSCRIPT_MESSAGES,
  planSnapshot,
  toApiMessages,
  totalMinutes,
  type ThreadEntry,
} from "./thread";

const proposal = (est = 2): ThreadEntry => ({
  role: "assistant",
  kind: "proposal",
  text: "plan",
  tasks: [
    { id: "1", title: "a", estPomodoros: est, donePomodoros: 0, done: false },
    { id: "2", title: "b", estPomodoros: est, donePomodoros: 0, done: false },
  ],
});

describe("thread — spec 004", () => {
  it("#3 estimateMinutes math incl. non-25m focus", () => {
    expect(estimateMinutes(2, 25)).toBe(50);
    expect(estimateMinutes(3, 45)).toBe(135);
    expect(estimateMinutes(1, 20)).toBe(20);
  });

  it("#3 totalMinutes sums a plan (2🍅 + 3🍅 @25m = 125m)", () => {
    expect(
      totalMinutes(
        [
          { estPomodoros: 2 },
          { estPomodoros: 3 },
        ],
        25,
      ),
    ).toBe(125);
  });

  it("#4 supersede: only the latest proposal is applicable", () => {
    const entries: ThreadEntry[] = [
      { role: "user", text: "goal" },
      proposal(2),
      { role: "user", text: "bigger" },
      proposal(4),
      { role: "assistant", kind: "message", text: "apply?" },
    ];
    expect(latestProposalIndex(entries)).toBe(3);
    expect(latestProposalIndex([])).toBe(-1);
    expect(latestProposalIndex([{ role: "user", text: "hi" }])).toBe(-1);
  });

  it("#5 trim: >20 messages sends exactly the last 20", () => {
    const entries: ThreadEntry[] = Array.from({ length: 30 }, (_, i) => ({
      role: "user",
      text: `m${i}`,
    }));
    const wire = toApiMessages(entries);
    expect(wire).toHaveLength(MAX_TRANSCRIPT_MESSAGES);
    expect(wire[0].content).toBe("m10");
    expect(wire[19].content).toBe("m29");
    expect(wire.every((m) => m.role === "user")).toBe(true);
  });

  it("#6 serialization: proposals keep their task list visible to the model", () => {
    const wire = toApiMessages([proposal(2)]);
    expect(wire[0].role).toBe("assistant");
    expect(wire[0].content).toContain("plan");
    expect(wire[0].content).toContain("1. a (2 🍅)");
    expect(wire[0].content).toContain("2. b (2 🍅)");
  });

  it("#6 planSnapshot strips ids and carries progress", () => {
    const snap = planSnapshot({
      goal: "g",
      activeTaskId: "1",
      tasks: [
        { id: "1", title: "a", estPomodoros: 2, donePomodoros: 1, done: false },
        { id: "2", title: "b", estPomodoros: 1, donePomodoros: 1, done: true },
      ],
    });
    expect(snap).toEqual({
      goal: "g",
      activeTaskId: "1",
      tasks: [
        { title: "a", estPomodoros: 2, donePomodoros: 1, done: false },
        { title: "b", estPomodoros: 1, donePomodoros: 1, done: true },
      ],
    });
  });
});
