import { beforeEach, describe, expect, it } from "vitest";
import { __clearMemoryForTests, loadTasks, saveTasks } from "../storage";
import {
  emptyTaskList,
  replaceList,
  restoreTaskList,
  setActiveTask,
  tickActiveTask,
  toggleTask,
  type Task,
} from "./model";

const mkTasks = (): Task[] => [
  { id: "t1", title: "outline", estPomodoros: 2, donePomodoros: 0, done: false },
  { id: "t2", title: "draft", estPomodoros: 4, donePomodoros: 0, done: false },
];

describe("task model + storage", () => {
  beforeEach(() => __clearMemoryForTests());

  it("#4 storage round-trip: save → reload → identical", () => {
    const l = tickActiveTask(setActiveTask(replaceList("thesis", mkTasks()), "t1"));
    saveTasks(l);
    expect(restoreTaskList(loadTasks())).toEqual(l);
  });

  it("toggle flips done only on the target task", () => {
    const l = toggleTask(replaceList("g", mkTasks()), "t1");
    expect(l.tasks[0].done).toBe(true);
    expect(l.tasks[1].done).toBe(false);
  });

  it("#5 tick increments only the attached task; no active task → no-op", () => {
    const l0 = replaceList("g", mkTasks());
    expect(tickActiveTask(l0)).toEqual(l0); // unattached completion: list untouched
    const l1 = tickActiveTask(setActiveTask(replaceList("g", mkTasks()), "t2"));
    expect(l1.tasks[1].donePomodoros).toBe(1);
    expect(l1.tasks[0].donePomodoros).toBe(0);
  });

  it("restore drops orphan activeTaskId and malformed tasks; junk → empty", () => {
    const junk = restoreTaskList({ goal: "g", tasks: [{ id: 1 }], activeTaskId: "ghost" });
    expect(junk.tasks).toEqual([]);
    expect(junk.activeTaskId).toBeNull();
    expect(restoreTaskList(null)).toEqual(emptyTaskList);
    expect(restoreTaskList("nope")).toEqual(emptyTaskList);
    const rounded = restoreTaskList({
      goal: "g",
      tasks: mkTasks(),
      activeTaskId: "ghost",
    });
    expect(rounded.activeTaskId).toBeNull();
    expect(rounded.tasks).toHaveLength(2);
  });

  it("D5: replaceList resets the previous list and clears attachment", () => {
    const before = toggleTask(setActiveTask(replaceList("old", mkTasks()), "t1"), "t1");
    const after = replaceList("new goal", mkTasks());
    expect(after.goal).toBe("new goal");
    expect(after.activeTaskId).toBeNull();
    expect(after.tasks[0].done).toBe(false);
    expect(before).not.toEqual(after); // previous list untouched by later ops
  });
});
