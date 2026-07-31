"use client";

// StatsPanel (spec 013) — the stats dock tab. Purely presentational: it renders
// the pure aggregates from src/lib/stats/dashboard.ts. No AI, no storage, no
// network — it always renders instantly (D2). Same quiet-instrument aesthetic
// as coach/recap: font-timer uppercase micro-labels, tabular-nums, muted text.

import { DASHBOARD_WINDOWS, type DashboardStats, type DashboardWindow } from "@/lib/stats/dashboard";

function hourLabel(h: number): string {
  return String(h % 24).padStart(2, "0");
}

interface Props {
  stats: DashboardStats;
  window: DashboardWindow;
  onWindowChange: (w: DashboardWindow) => void;
}

const cardLabel = "font-timer text-[9px] uppercase tracking-[0.2em] text-muted-foreground";
const cardValue = "font-timer text-lg tabular-nums text-foreground";

export function StatsPanel({ stats, window, onWindowChange }: Props) {
  const hasFocus = stats.focusSessions > 0;
  const maxMinutes = Math.max(1, ...stats.days.map((d) => d.focusMinutes));

  return (
    <div className="px-4 py-3">
      {/* F2 — window selector */}
      <div className="flex items-center gap-1">
        {DASHBOARD_WINDOWS.map((w) => (
          <button
            key={w}
            onClick={() => onWindowChange(w)}
            aria-pressed={w === window}
            className={`rounded-full px-2.5 py-0.5 font-timer text-[10px] uppercase tracking-[0.15em] transition-colors ${
              w === window
                ? "bg-foreground text-background"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
          >
            {w}d
          </button>
        ))}
      </div>

      {/* F3 — daily focus-minutes bar chart (zero-dep, accessible columns) */}
      <div className="mt-4 flex h-24 items-end gap-1" role="img" aria-label="Focus minutes per day">
        {stats.days.map((d) => {
          const height = d.focusMinutes > 0 ? Math.max((d.focusMinutes / maxMinutes) * 100, 6) : 0;
          const isPeak = d.focusMinutes > 0 && d.focusMinutes === maxMinutes;
          return (
            <div
              key={d.key}
              className="flex h-full flex-1 flex-col items-center justify-end gap-1"
              aria-label={`${d.label}: ${d.focusMinutes} focus minutes`}
            >
              <div
                className={`w-full rounded-sm transition-colors ${
                  isPeak ? "bg-accent-focus" : "bg-accent-focus/40"
                } ${d.focusMinutes === 0 ? "bg-foreground/10" : ""}`}
                style={{ height: `${height}%` }}
              />
              <span className="font-timer text-[9px] uppercase text-muted-foreground">{d.label}</span>
            </div>
          );
        })}
      </div>

      {/* F8 — honesty gate: no focus, no zeroed-out fake cards */}
      {!hasFocus && (
        <p className="pt-3 text-center font-timer text-xs text-muted-foreground">
          no focus sessions in this window — they&apos;ll show up here once you complete one.
        </p>
      )}

      {hasFocus && (
        <>
          {/* F4 — stat cards */}
          <div className="mt-4 grid grid-cols-2 gap-2">
            <StatCard label="sessions" value={String(stats.focusSessions)} />
            <StatCard label="focus" value={`${Math.round(stats.focusMinutes)}m`} />
            <StatCard label="active days" value={String(stats.activeDays)} />
            <StatCard label="streak" value={String(stats.dayStreak)} />
          </div>

          {/* F4 — best window spans the card row */}
          {stats.bestWindowStart !== null && (
            <div className="mt-2 flex items-baseline justify-between rounded-md border border-border bg-card px-3 py-2">
              <span className={cardLabel}>best focus window</span>
              <span className={cardValue}>
                ≈ {hourLabel(stats.bestWindowStart)}–{hourLabel(stats.bestWindowStart + 3)}
              </span>
            </div>
          )}

          {/* F5 — week-over-week */}
          {stats.weekDelta && (
            <p className="pt-3 font-timer text-[11px] tabular-nums text-muted-foreground">
              this week <span className="text-foreground">{stats.weekDelta.thisWeekMinutes}m</span> · last week{" "}
              {stats.weekDelta.lastWeekMinutes}m ·{" "}
              <span className={stats.weekDelta.deltaPct >= 0 ? "text-accent-break" : "text-accent-focus"}>
                {stats.weekDelta.deltaPct > 0 ? "+" : ""}
                {stats.weekDelta.deltaPct}%
              </span>
            </p>
          )}

          {/* F6 — interruption breakdown */}
          <p className="pt-4 font-timer text-[9px] uppercase tracking-[0.2em] text-muted-foreground">
            distractions
          </p>
          {stats.interruptions.length === 0 ? (
            <p className="pt-1 font-timer text-xs text-muted-foreground">
              no interruptions logged in this window.
            </p>
          ) : (
            <div className="flex flex-col gap-1.5 pt-2">
              {stats.interruptions.map((row) => {
                const share = row.count / stats.interruptions[0].count;
                return (
                  <div key={row.type} className="flex items-center gap-2">
                    <span className="w-24 shrink-0 truncate font-timer text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
                      {row.type}
                    </span>
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-foreground/10">
                      <div className="h-full rounded-full bg-foreground/60" style={{ width: `${share * 100}%` }} />
                    </div>
                    <span className="w-6 shrink-0 text-right font-timer text-[11px] tabular-nums text-foreground">
                      {row.count}
                    </span>
                  </div>
                );
              })}
              <p className="pt-1 font-timer text-[10px] tabular-nums text-muted-foreground">
                {stats.interruptionsPerFocusSession.toFixed(1)} per focus session
              </p>
            </div>
          )}

          {/* F7 — task progress */}
          {stats.tasksCreated > 0 && (
            <p className="pt-4 font-timer text-[9px] uppercase tracking-[0.2em] text-muted-foreground">
              tasks
            </p>
          )}
          {stats.tasksCreated > 0 && (
            <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1 font-timer text-[11px] tabular-nums text-muted-foreground">
              <span>
                {stats.tasksCompleted}/{stats.tasksCreated} done
              </span>
              <span>
                {stats.pomodorosTicked}/{stats.pomodorosEstimated} pomodoros
              </span>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between rounded-md border border-border bg-card px-3 py-2">
      <span className={cardLabel}>{label}</span>
      <span className={cardValue}>{value}</span>
    </div>
  );
}
