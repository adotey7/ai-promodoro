"use client";

// Theme toggle for the timer screen's utility cluster. Three-state cycle:
// light → dark → system (follows the OS), matching the app's persisted theme
// preference. The current mode is shown as Sun / Moon / Monitor and the label
// names the *next* mode, so one click always takes you somewhere predictable.

import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme, type Theme } from "@/lib/theme";

const NEXT: Record<Theme, Theme> = { light: "dark", dark: "system", system: "light" };
const LABEL: Record<Theme, string> = {
  light: "Switch to dark mode",
  dark: "Switch to system mode",
  system: "Switch to light mode",
};
const ICON: Record<Theme, typeof Sun> = { light: Sun, dark: Moon, system: Monitor };

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const Icon = ICON[theme];
  return (
    <button
      type="button"
      aria-label={LABEL[theme]}
      title={LABEL[theme]}
      onClick={() => setTheme(NEXT[theme])}
      className="text-muted-foreground transition-colors hover:text-foreground"
    >
      <Icon className="size-3.5" />
    </button>
  );
}
