"use client";

// Theme state (light / dark / system) for the app. Hand-rolled to follow the
// Next 16 "prevent flash before hydration" pattern: an inline <head> script in
// layout.tsx applies the saved theme before first paint; this provider keeps
// React state in sync, persists changes, and follows OS changes live in system
// mode. The resolved theme toggles the `.dark` class on <html>, which drives
// the Tailwind v4 `@custom-variant dark` and the token sets in globals.css.

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type Theme = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

const STORAGE_KEY = "theme";
const DARK_QUERY = "(prefers-color-scheme: dark)";

function readStoredTheme(): Theme {
  try {
    const v = window.localStorage.getItem(STORAGE_KEY);
    if (v === "light" || v === "dark" || v === "system") return v;
  } catch {
    // localStorage unavailable (private mode / storage disabled) — fall through
  }
  return "system";
}

function prefersDark(): boolean {
  return window.matchMedia(DARK_QUERY).matches;
}

function applyResolved(resolved: ResolvedTheme) {
  const root = document.documentElement;
  root.classList.toggle("dark", resolved === "dark");
  root.style.colorScheme = resolved;
}

interface ThemeContextValue {
  theme: Theme;
  resolved: ResolvedTheme;
  setTheme: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() =>
    typeof window === "undefined" ? "system" : readStoredTheme(),
  );
  // Track the OS preference as state so the matchMedia listener is the only
  // "external system" subscription; resolved is derived, not stored.
  const [osDark, setOsDark] = useState<boolean>(() =>
    typeof window === "undefined" ? false : prefersDark(),
  );

  // Follow OS theme changes live (setState only in the subscription callback).
  useEffect(() => {
    const mql = window.matchMedia(DARK_QUERY);
    const onChange = (e: MediaQueryListEvent) => setOsDark(e.matches);
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);

  // Derived during render — no effect needed to resolve.
  const resolved: ResolvedTheme =
    theme === "system" ? (osDark ? "dark" : "light") : theme;

  // Keep the DOM in sync with the resolved theme. Idempotent on mount — the
  // inline <head> script already applied the class before first paint.
  useEffect(() => {
    applyResolved(resolved);
  }, [resolved]);

  // Persist on explicit changes (mount also runs this, harmlessly).
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // ignore storage failures
    }
  }, [theme]);

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, resolved, setTheme }),
    [theme, resolved],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within <ThemeProvider>");
  return ctx;
}
