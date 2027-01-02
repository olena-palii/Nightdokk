import { TODAY } from "@/domain/today";
import type { ProviderId } from "@/domain/types";
import type { HistoryContribution, HistoryEntry } from "@/domain/history";
import { PAST_HISTORY } from "./pastRuns";
import { DEFAULT_PROFILE, DOUBLE_REVIEW, LOW_COST } from "./profiles";

const by = (agent: string, provider: ProviderId, tokens: number): HistoryContribution => ({
  agent,
  provider,
  tokens,
});

export const PROJECT_HISTORY: readonly HistoryEntry[] = [
  { id: "h-401", projectId: "nightdokk", date: TODAY, time: "10:20", kind: "started", title: "Keep the run filter after a reload", runId: "run-126", contributions: [by("coder", "codex", 210_000), by("coder", "claude", 64_000)] },
  { id: "h-402", projectId: "grand-capital", date: TODAY, time: "10:15", kind: "started", title: "Round statement totals the way the bank does", runId: "run-127", contributions: [by("coder", "codex", 180_000)] },
  { id: "h-403", projectId: "nightdokk", date: TODAY, time: "09:58", kind: "started", title: "Keep the preview of a note while you scroll", runId: "run-128", contributions: [by("coder", "codex", 320_000)] },
  { id: "h-1", projectId: "nightdokk", date: TODAY, time: "09:08", kind: "waiting", title: "Choose container workspace cleanup policy for idle worktrees", runId: "run-106", contributions: [by("researcher", "codex", 24_900), by("coder", "codex", 12_300)] },
  { id: "h-2", projectId: "nightdokk", date: TODAY, time: "08:58", kind: "waiting", title: "Unify hover colors on secondary buttons", runId: "run-110", contributions: [by("coder", "claude", 41_000)] },
  { id: "h-3", projectId: "nightdokk", date: TODAY, time: "08:43", kind: "started", title: "Highlight P0/P1 findings in decision rail", runId: "run-107", contributions: [by("coder", "claude", 72_000)] },
  { id: "h-4", projectId: "nightdokk", date: TODAY, time: "06:10", kind: "merged", title: "Centralize light/dark palette tokens", runId: "run-111", profile: DEFAULT_PROFILE, contributions: [by("coder", "claude", 118_000)] },
  { id: "h-5", projectId: "nightdokk", date: TODAY, time: "03:40", kind: "merged", title: "Render acceptance criteria checklist", runId: "run-112", profile: DOUBLE_REVIEW, contributions: [by("coder", "claude", 64_000)] },
  { id: "h-24", projectId: "nightdokk", date: TODAY, time: "10:02", kind: "waiting", title: "Group run history by day", runId: "run-118", contributions: [by("coder", "claude", 2_400_000), by("verifier", "claude", 620_000)] },
  { id: "h-25", projectId: "nightdokk", date: TODAY, time: "09:40", kind: "waiting", title: "Show the last backup time in Settings", runId: "run-119", contributions: [by("coder", "claude", 142_000)] },
  { id: "h-130", projectId: "nightdokk", date: TODAY, time: "10:02", kind: "merged", title: "Keep the chat open on a narrow screen", runId: "run-204", profile: DEFAULT_PROFILE, contributions: [by("coder", "claude", 90_000), by("verifier", "claude", 26_000)] },
  { id: "h-131", projectId: "nightdokk", date: TODAY, time: "09:40", kind: "merged", title: "Keep the reason of a stopped run", runId: "run-205", profile: LOW_COST, contributions: [by("coder", "codex", 74_000)], rollbackBlocker: { kind: "database" } },
  { id: "h-132", projectId: "nightdokk", date: TODAY, time: "09:15", kind: "merged", title: "Show the queue on the page of a run", runId: "run-206", profile: DOUBLE_REVIEW, contributions: [by("coder", "claude", 67_000)] },
  { id: "h-134", projectId: "nightdokk", date: TODAY, time: "09:14", kind: "merged", title: "Retry a failed fetch once", runId: "run-207", profile: LOW_COST, contributions: [by("coder", "codex", 58_000)], rollbackBlocker: { kind: "later_changes", count: 2 } },
  { id: "h-133", projectId: "nightdokk", date: TODAY, time: "09:12", kind: "merged", title: "Sort sessions by last activity", runId: "run-208", profile: DEFAULT_PROFILE, contributions: [by("coder", "claude", 58_000)] },
  { id: "h-135", projectId: "nightdokk", date: TODAY, time: "08:05", kind: "merged", title: "Open the last chat after a reload", runId: "run-209", profile: DEFAULT_PROFILE, contributions: [by("coder", "claude", 44_000)], rollbackFailure: "Nothing was merged: the automatic tests failed in the chat window" },
  { id: "h-6", projectId: "nightdokk", date: TODAY, time: "02:36", kind: "waiting", title: "Refactor prototype into feature-flagged modules", runId: "run-104", contributions: [by("coder", "claude", 131_600)] },
  { id: "h-7", projectId: "nightdokk", date: TODAY, time: "02:30", kind: "started", title: "SQLite WAL backup verification under concurrent writes", runId: "session-57", contributions: [by("autonomous", "claude", 88_400)] },
  { id: "h-8", projectId: "nightdokk", date: TODAY, time: "02:29", kind: "merged", title: "Inline reply box for waiting_input runs", runId: "run-113", profile: DOUBLE_REVIEW, contributions: [by("coder", "claude", 83_000)] },
  { id: "h-121", projectId: "orbit-audio", date: TODAY, time: "10:41", kind: "started", title: "Fade out long chimes", runId: "run-121", contributions: [] },
  { id: "h-122", projectId: "orbit-audio", date: TODAY, time: "10:36", kind: "waiting", title: "Fix chime playing twice on wake", runId: "run-122", contributions: [] },
  { id: "h-123", projectId: "orbit-audio", date: TODAY, time: "10:28", kind: "waiting", title: "Mute chimes during screen sharing", runId: "run-123", contributions: [] },
  { id: "h-120", projectId: "grand-capital", date: TODAY, time: "02:10", kind: "started", title: "Group statement lines by merchant", runId: "run-120", contributions: [by("coder", "claude", 52_000), by("verifier", "claude", 9_000)] },
  { id: "h-9", projectId: "nightdokk", date: "2026-12-12", time: "16:20", kind: "merged", title: "Add busy timeout to worker database connections", runId: "run-096", profile: DEFAULT_PROFILE, contributions: [by("verifier", "codex", 46_000), by("reviewer", "claude", 21_500)] },
  { id: "h-10", projectId: "nightdokk", date: "2026-12-11", time: "17:45", kind: "waiting", title: "Add busy timeout to worker database connections", runId: "run-096", contributions: [by("coder", "codex", 138_000)], reviewRejections: 1 },
  { id: "h-11", projectId: "nightdokk", date: "2026-12-11", time: "11:15", kind: "failed", title: "Stopped after three loops on the same lint error", runId: "run-093", contributions: [by("coder", "codex", 412_000), by("reviewer", "claude", 96_000)] },
  { id: "h-12", projectId: "nightdokk", date: "2026-12-08", time: "14:05", kind: "merged", title: "Use the on-primary token in the header badge", runId: "run-088", profile: DEFAULT_PROFILE, contributions: [by("coder", "claude", 37_000)] },

  { id: "h-13", projectId: "grand-capital", date: TODAY, time: "09:16", kind: "waiting", title: "Resolve multi-currency rounding discrepancy on statement export", runId: "run-105", contributions: [by("coder", "claude", 49_600)] },
  { id: "h-14", projectId: "grand-capital", date: TODAY, time: "09:15", kind: "ready", title: "Show account names in the transfer list", runId: "run-115", contributions: [by("coder", "claude", 67_000)] },
  { id: "h-27", projectId: "grand-capital", date: TODAY, time: "09:12", kind: "ready", title: "Sort accounts by last activity", runId: "run-116", contributions: [by("coder", "claude", 58_000)] },
  { id: "h-15", projectId: "grand-capital", date: TODAY, time: "08:22", kind: "started", title: "Fix duplicate rows after re-importing a statement", runId: "run-114", contributions: [by("coder", "claude", 118_000)] },
  { id: "h-16", projectId: "grand-capital", date: TODAY, time: "02:14", kind: "ready", title: "Add CSV import validation for multi-currency statements", runId: "run-103", contributions: [by("coder", "codex", 85_000), by("reviewer", "claude", 19_200)] },
  { id: "h-17", projectId: "grand-capital", date: "2026-12-11", time: "15:30", kind: "merged", title: "Import holdings from a bank statement", runId: "run-094", contributions: [by("reviewer", "claude", 58_000)] },
  { id: "h-18", projectId: "grand-capital", date: "2026-12-10", time: "18:10", kind: "ready", title: "Import holdings from a bank statement", runId: "run-094", contributions: [by("coder", "codex", 360_000)], reviewRejections: 1 },
  { id: "h-19", projectId: "grand-capital", date: "2026-12-07", time: "10:40", kind: "failed", title: "Chart export ran out of memory", runId: "run-085", contributions: [by("coder", "codex", 121_000)], reviewRejections: 1 },

  { id: "h-26", projectId: "grand-capital", date: TODAY, time: "09:40", kind: "waiting", title: "Match transfers that arrive split into several payments", runId: "run-117", contributions: [by("coder", "codex", 443_000), by("verifier", "codex", 88_000)] },
  { id: "h-20", projectId: "orbit-audio", date: TODAY, time: "09:14", kind: "failed", title: "Debounce rapid notification bursts", runId: "run-108", contributions: [by("coder", "codex", 58_000)] },
  { id: "h-21", projectId: "orbit-audio", date: TODAY, time: "01:08", kind: "started", title: "Tune notification chime envelope to prevent clipping", runId: "session-41", contributions: [by("coder", "codex", 95_000)] },
  { id: "h-22", projectId: "orbit-audio", date: "2026-12-12", time: "13:25", kind: "merged", title: "Load chimes before the first notification", runId: "run-098", contributions: [by("coder", "antigravity", 84_000), by("reviewer", "claude", 26_000)] },
  { id: "h-136", projectId: "nightdokk", date: "2026-12-07", time: "16:10", kind: "merged", title: "Shorten the titles in the menu", runId: "run-210", profile: LOW_COST, contributions: [by("coder", "claude", 39_000)] },
  { id: "h-137", projectId: "nightdokk", date: "2026-12-07", time: "11:30", kind: "merged", title: "Group the alerts of one run", runId: "run-211", profile: DEFAULT_PROFILE, contributions: [by("coder", "claude", 52_000)] },
  { id: "h-138", projectId: "nightdokk", date: "2026-12-06", time: "15:05", kind: "merged", title: "Keep the scroll place of a long diff", runId: "run-212", profile: DEFAULT_PROFILE, contributions: [by("coder", "claude", 61_000)] },
  { id: "h-139", projectId: "nightdokk", date: "2026-12-05", time: "10:20", kind: "merged", title: "Name the branch after the task", runId: "run-213", profile: DOUBLE_REVIEW, contributions: [by("coder", "codex", 48_000)] },
  { id: "h-301", projectId: "nightdokk", date: "2026-12-03", time: "17:40", kind: "merged", title: "Show the model beside each step", runId: "run-214", profile: DEFAULT_PROFILE, contributions: [by("coder", "claude", 43_000)] },
  { id: "h-302", projectId: "nightdokk", date: "2026-12-01", time: "09:55", kind: "merged", title: "Keep a draft reply after a reload", runId: "run-215", profile: DEFAULT_PROFILE, contributions: [by("coder", "claude", 57_000)] },
  { id: "h-58", projectId: "nightdokk", date: "2026-11-23", time: "09:40", kind: "started", title: "Find why the nightly backup grew", runId: "session-58", contributions: [] },
  { id: "h-23", projectId: "orbit-audio", date: "2026-12-09", time: "16:50", kind: "merged", title: "Keep the chosen output device after a restart", runId: "run-091", contributions: [by("coder", "claude", 62_000)] },
  ...PAST_HISTORY,
];
