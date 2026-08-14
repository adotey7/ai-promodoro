"use client";

// Task list state + persistence (spec 002 F5–F7), hydrate-on-mount like usePomodoro.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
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

// Finding 2 — stable snapshots for useSyncExternalStore (see usePomodoro).
const EMPTY_SUBSCRIBE = () => () => {};
const SERVER_TASKS_STATE = emptyTaskList;

export function useTasks() {
  const hydrated = useRef(false);

  // Finding 2: hydration-safe single read. Server render shows the empty
  // default; the client's first commit reads localStorage once and renders the
  // restored list with no empty→restored flash and no hydration mismatch.
  const restoreCacheRef = useRef<TaskListState | null>(null);
  const hydratedList = useSyncExternalStore(
    EMPTY_SUBSCRIBE,
    () => {
      if (restoreCacheRef.current === null) {
        restoreCacheRef.current = restoreTaskList(loadTasks());
      }
      return restoreCacheRef.current;
    },
    () => SERVER_TASKS_STATE,
  );
  const [localList, setLocalList] = useState<TaskListState | null>(null);
  const list = localList ?? hydratedList;

  const listRef = useRef(list);
  useEffect(() => {
    listRef.current = list;
  }, [list]);

  // Resolves functional updates against the committed list and promotes the
  // store to local state on the first user action.
  const setList = useCallback((update: TaskListState | ((prev: TaskListState) => TaskListState)) => {
    setLocalList((cur) => {
      const prev = cur ?? listRef.current;
      return typeof update === "function" ? update(prev) : update;
    });
  }, []);

  useEffect(() => {
    hydrated.current = true;
  }, []);

  useEffect(() => {
    if (hydrated.current) saveTasks(list);
  }, [list]);

  const replace = useCallback(
    (goal: string, tasks: Task[]) =>
      setList({ goal, tasks, activeTaskId: null }),
    [setList],
  );
  const toggle = useCallback((id: string) => setList((l) => toggleTask(l, id)), [setList]);
  const attach = useCallback((id: string | null) => setList((l) => setActiveTask(l, id)), [setList]);
  const tickActive = useCallback(() => setList((l) => tickActiveTask(l)), [setList]);

  return { list, active: activeTask(list), replace, toggle, attach, tickActive };
}
