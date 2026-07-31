"use client";

// Task list state + persistence (spec 002 F5–F7), hydrate-on-mount like usePomodoro.
import { useCallback, useEffect, useRef, useState } from "react";
import { loadTasks, saveTasks } from "@/lib/storage";
import {
  activeTask,
  emptyTaskList,
  restoreTaskList,
  setActiveTask,
  tickActiveTask,
  toggleTask,
  type Task,
  type TaskListState,
} from "./model";

export function useTasks() {
  const [list, setList] = useState<TaskListState>(emptyTaskList);
  const hydrated = useRef(false);

  // Server render always shows empty; persisted list appears after mount.
  useEffect(() => {
    // Deliberate hydration-after-mount: one extra render after first paint is
    // the whole point of the pattern (localStorage is a client-only external
    // system), not a cascading-render bug.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setList(restoreTaskList(loadTasks()));
    hydrated.current = true;
  }, []);

  useEffect(() => {
    if (hydrated.current) saveTasks(list);
  }, [list]);

  const replace = useCallback(
    (goal: string, tasks: Task[]) =>
      setList({ goal, tasks, activeTaskId: null }),
    [],
  );
  const toggle = useCallback((id: string) => setList((l) => toggleTask(l, id)), []);
  const attach = useCallback((id: string | null) => setList((l) => setActiveTask(l, id)), []);
  const tickActive = useCallback(() => setList((l) => tickActiveTask(l)), []);

  return { list, active: activeTask(list), replace, toggle, attach, tickActive };
}
