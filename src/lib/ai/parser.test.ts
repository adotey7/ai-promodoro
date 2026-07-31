import { describe, expect, it } from "vitest";
import { parseBreakdown, parseChatReply, parseInsights, parseRecap, ParserError } from "./parser";

const validTasks = {
  kind: "tasks",
  tasks: [
    { title: "Draft the chapter outline", estPomodoros: 2 },
    { title: "Write the introduction section", estPomodoros: 3 },
    { title: "Write the methods section", estPomodoros: 4 },
    { title: "Self-edit pass", estPomodoros: 1 },
  ],
};

describe("parseBreakdown — tasks", () => {
  it("#1 valid AI payload → typed task list (ids, zeroed counters)", () => {
    const r = parseBreakdown(validTasks);
    expect(r.kind).toBe("tasks");
    if (r.kind !== "tasks") return;
    expect(r.tasks).toHaveLength(4);
    for (const t of r.tasks) {
      expect(t.id).toBeTruthy();
      expect(t.donePomodoros).toBe(0);
      expect(t.done).toBe(false);
    }
    expect(r.tasks[0].title).toBe("Draft the chapter outline");
  });

  it("#2 clamped/rounded into 1–4: 9 → 4, 0.7 → 1", () => {
    const r = parseBreakdown({
      kind: "tasks",
      tasks: [
        { title: "a", estPomodoros: 9 },
        { title: "b", estPomodoros: 0.7 },
        { title: "c", estPomodoros: 2 },
        { title: "d", estPomodoros: -3 },
      ],
    });
    if (r.kind !== "tasks") throw new Error("expected tasks");
    expect(r.tasks.map((t) => t.estPomodoros)).toEqual([4, 1, 2, 1]);
  });

  it("#2b non-finite estimate → ParserError (unclammable is off-contract)", () => {
    expect(() =>
      parseBreakdown({
        kind: "tasks",
        tasks: [
          { title: "a", estPomodoros: Number.NaN },
          { title: "b", estPomodoros: 1 },
          { title: "c", estPomodoros: 1 },
          { title: "d", estPomodoros: 1 },
        ],
      }),
    ).toThrow(ParserError);
  });

  it("#3 truncated / non-contract JSON → ParserError, no partial state", () => {
    const junk: unknown[] = [
      null,
      "not an object",
      { kind: "tasks" }, // missing tasks array
      { kind: "tasks", tasks: [] }, // empty tasks array (below min 1)
      { kind: "tasks", tasks: validTasks.tasks.map((t) => ({ ...t, title: "" })) }, // empty title
      { kind: "unknown-kind" },
    ];
    for (const j of junk) expect(() => parseBreakdown(j)).toThrow(ParserError);
    // a truncated-fetch analogue: JSON.parse of a cut string throws before we ever see it;
    // simulate by feeding the partially-parsed shape none of which validates
    expect(() => parseBreakdown({ kin: "tasks", tasks: validTasks.tasks })).toThrow(ParserError);
  });

  it("questions payload passes through verbatim", () => {
    const r = parseBreakdown({
      kind: "questions",
      questions: ["Who is the reader?", "What is the deadline?"],
    });
    expect(r).toEqual({ kind: "questions", questions: ["Who is the reader?", "What is the deadline?"] });
  });

  it("more than 8 tasks → rejected (F4 bounds)", () => {
    expect(() =>
      parseBreakdown({
        kind: "tasks",
        tasks: Array.from({ length: 9 }, (_, i) => ({ title: `t${i}`, estPomodoros: 1 })),
      }),
    ).toThrow(ParserError);
  });

  it("single-task breakdown accepted (min 1, the 'read a 30 min book' case)", () => {
    const r = parseBreakdown({
      kind: "tasks",
      tasks: [{ title: "Read for 30 minutes", estPomodoros: 1 }],
    });
    if (r.kind !== "tasks") throw new Error("expected tasks");
    expect(r.tasks).toHaveLength(1);
    expect(r.tasks[0].title).toBe("Read for 30 minutes");
    expect(r.tasks[0].estPomodoros).toBe(1);
  });
});

describe("parseInsights � spec 003 test #7", () => {
  const good = {
    kind: "insights",
    insights: [
      { title: "Guard the morning", detail: "4 of 6 sessions started 09�12 � schedule hard work then." },
      { title: "Shorter lists", detail: "You ticked 5 of 12 planned pomodoros last week � cut scope." },
    ],
  };

  it("valid payload ? typed insights", () => {
    expect(parseInsights(good)).toEqual(good.insights);
  });

  it("more than 3 insights ? capped at 3", () => {
    const many = {
      kind: "insights",
      insights: Array.from({ length: 5 }, (_, i) => ({ title: `t${i}`, detail: `d${i}` })),
    };
    expect(parseInsights(many)).toHaveLength(3);
  });

  it("off-contract shapes throw ParserError", () => {
    for (const bad of [
      { kind: "tasks", tasks: [] },
      { kind: "insights", insights: [] },
      { kind: "insights", insights: [{ title: "x", detail: "" }] },
      { kind: "insights" },
      null,
    ]) {
      expect(() => parseInsights(bad)).toThrow(ParserError);
    }
  });
});

describe("parseChatReply � spec 004", () => {
  const fourTasks = [
    { title: "a", estPomodoros: 1 },
    { title: "b", estPomodoros: 2 },
    { title: "c", estPomodoros: 3 },
    { title: "d", estPomodoros: 4 },
  ];

  it("#1 valid message ? typed message", () => {
    expect(parseChatReply({ kind: "message", text: "When is this due?" })).toEqual({
      kind: "message",
      text: "When is this due?",
    });
  });

  it("#1 valid proposal ? normalized Task[] (ids, zeroed counters)", () => {
    const r = parseChatReply({ kind: "proposal", text: "Here's the plan:", tasks: fourTasks });
    if (r.kind !== "proposal") throw new Error("expected proposal");
    expect(r.text).toBe("Here's the plan:");
    expect(r.tasks).toHaveLength(4);
    for (const t of r.tasks) {
      expect(t.id).toBeTruthy();
      expect(t.donePomodoros).toBe(0);
      expect(t.done).toBe(false);
    }
  });

  it("#2 estimates clamped like spec 002 D3: 0 / 2.7 / 99 ? 1 / 3 / 4", () => {
    const r = parseChatReply({
      kind: "proposal",
      text: "p",
      tasks: [
        { title: "a", estPomodoros: 0 },
        { title: "b", estPomodoros: 2.7 },
        { title: "c", estPomodoros: 99 },
        { title: "d", estPomodoros: 2 },
      ],
    });
    if (r.kind !== "proposal") throw new Error("expected proposal");
    expect(r.tasks.map((t) => t.estPomodoros)).toEqual([1, 3, 4, 2]);
  });

  it("#1 off-contract shapes ? ParserError (5 shapes)", () => {
    for (const bad of [
      { kind: "unknown" },
      { kind: "message" }, // missing text
      { kind: "message", text: "" }, // empty text
      { kind: "proposal", text: "p", tasks: [] }, // empty tasks (below min 1)
      { kind: "proposal", text: "p", tasks: Array.from({ length: 9 }, (_, i) => ({ title: "t" + i, estPomodoros: 1 })) }, // > 8
    ]) {
      expect(() => parseChatReply(bad)).toThrow(ParserError);
    }
  });

  it("#1 single-task proposal accepted (min 1, the 'read a 30 min book' case)", () => {
    const r = parseChatReply({
      kind: "proposal",
      text: "Here's the plan:",
      tasks: [{ title: "Read book for 30 minutes", estPomodoros: 1 }],
    });
    if (r.kind !== "proposal") throw new Error("expected proposal");
    expect(r.tasks).toHaveLength(1);
    expect(r.tasks[0].estPomodoros).toBe(1);
  });
});

describe("parseRecap � spec 010 test #3", () => {
  it("valid payload ? trimmed recap string", () => {
    expect(parseRecap({ recap: "  You focused 75 minutes today.  " })).toBe("You focused 75 minutes today.");
  });

  it("off-contract shapes throw ParserError", () => {
    for (const bad of [
      {},
      { recap: "" },
      { recap: "  " },
      { recap: 42 },
      { insights: [{ title: "x", detail: "y" }] },
      null,
    ]) {
      expect(() => parseRecap(bad)).toThrow(ParserError);
    }
  });
});

