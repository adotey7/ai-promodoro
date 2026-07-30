// Pure task-list operations (spec 002 F5–F7). No DOM, no storage imports —
// mirrors timer/machine.ts so every transition is unit-testable.

export interface Task {
  id: string;
  title: string;
  estPomodoros: number; // clamped 1–4 by the parser (D3)
  donePomodoros: number; // F6: natural focus completions tick this
  done: boolean; // manual checkbox
}

export interface TaskListState {
  goal: string;
  tasks: Task[];
  activeTaskId: string | null;
}

export const emptyTaskList: TaskListState = { goal: "", tasks: [], activeTaskId: null };

/** D5: a fresh breakdown replaces the old list wholesale. */
export function replaceList(goal: string, tasks: Task[]): TaskListState {
  return { goal, tasks, activeTaskId: null };
}

export function toggleTask(l: TaskListState, id: string): TaskListState {
  return {
    ...l,
    tasks: l.tasks.map((t) => (t.id === id ? { ...t, done: !t.done } : t)),
  };
}

/** F5/F6: attach (or detach with null) — the timer never depends on it. */
export function setActiveTask(l: TaskListState, id: string | null): TaskListState {
  return { ...l, activeTaskId: id };
}

/** F6: one naturally-completed focus interval ticks the attached task.
 * Reaching the estimate marks it done and hands focus to the next open task. */
export function tickActiveTask(l: TaskListState): TaskListState {
  if (!l.activeTaskId) return l;
  const tasks = l.tasks.map((t) => {
    if (t.id !== l.activeTaskId || t.done) return t;
    const donePomodoros = Math.min(t.donePomodoros + 1, t.estPomodoros);
    return { ...t, donePomodoros, done: donePomodoros >= t.estPomodoros };
  });
  const finished = tasks.find((t) => t.id === l.activeTaskId);
  const activeTaskId =
    finished && finished.done ? tasks.find((t) => !t.done)?.id ?? null : l.activeTaskId;
  return { ...l, tasks, activeTaskId };
}

export function activeTask(l: TaskListState): Task | null {
  return l.tasks.find((t) => t.id === l.activeTaskId) ?? null;
}

/** F7: defensively rebuild persisted state; junk in → empty list out. */
export function restoreTaskList(raw: unknown): TaskListState {
  const s = raw as Partial<TaskListState> | null;
  if (!s || typeof s.goal !== "string" || !Array.isArray(s.tasks)) return emptyTaskList;
  const tasks: Task[] = [];
  for (const t of s.tasks as Partial<Task>[]) {
    if (
      typeof t?.id === "string" &&
      typeof t.title === "string" &&
      typeof t.estPomodoros === "number" &&
      typeof t.donePomodoros === "number" &&
      typeof t.done === "boolean"
    ) {
      tasks.push({
        id: t.id,
        title: t.title,
        estPomodoros: t.estPomodoros,
        donePomodoros: t.donePomodoros,
        done: t.done,
      });
    }
  }
  const activeTaskId =
    typeof s.activeTaskId === "string" && tasks.some((t) => t.id === s.activeTaskId)
      ? s.activeTaskId
      : null;
  return { goal: s.goal, tasks, activeTaskId };
}
