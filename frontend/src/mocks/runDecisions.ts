import type { JournalEntry, JournalLink } from "@/domain/runDecisions";

type Written = JournalEntry extends infer Entry ? (Entry extends JournalEntry ? Omit<Entry, "id"> : never) : never;

const journal = (entries: readonly Written[]): JournalEntry[] => entries.map((entry, index) => ({ ...entry, id: `written-${String(index)}` }));

const PLAN: JournalLink = { tab: "plan", label: "Plan" };
const PLAN_2: JournalLink = { tab: "plan", label: "Plan version 2" };
const CHAT: JournalLink = { tab: "chat", label: "Question in Chat" };
const STREAM: JournalLink = { tab: "stream", label: "Stream" };
const ISSUES: JournalLink = { tab: "issues", label: "Issues" };
const issue = (key: string): JournalLink => ({ tab: "issues", label: `Issue ${key}` });

const NORI = { name: "Nori", role: "Coordinator" } as const;
const FERN = { name: "Fern", role: "Coordinator" } as const;
const SUNNY = { name: "Sunny", role: "Implement" } as const;
const ORBIT = { name: "Orbit", role: "Reproduce" } as const;
const DUSK = { name: "Dusk", role: "Reviewer" } as const;
const RUNE = { name: "Rune", role: "Reviewer" } as const;

export const RUN_JOURNALS: Record<string, readonly JournalEntry[]> = {
  "run-104": journal([
    {
      atMin: 0, who: NORI, kind: "decision", what: "Route: skipped Reproduce",
      why: "The task is a refactor, not a bug, so there is nothing to reproduce.",
      result: "Implement comes first.", link: PLAN,
    },
    { atMin: 1, who: NORI, kind: "action", what: "Handed palette and typography to Implement", result: "Implement started.", link: null },
    { atMin: 12, who: NORI, kind: "blocker", what: "Asked whether palettes should be per project", result: "You replied: per project.", link: CHAT },
    {
      atMin: 16, who: NORI, kind: "decision", what: "Did not install a visual comparison tool",
      why: "It needs network access, and no check in this run depends on it.",
      result: "Nothing is blocked. The report shows the screens side by side.", link: null,
    },
    { atMin: 21, who: SUNNY, kind: "action", what: "Finished palette and typography", result: "Commit 7c21e0d.", link: null },
    { atMin: 51, who: SUNNY, kind: "action", what: "Finished the shared Button, Badge, Tabs and Meter", result: "Commit a4c91f2.", link: null },
    { atMin: 52, who: DUSK, kind: "action", what: "Reported hardcoded hex colors in Badge", result: "Filed as ND-35, P1.", link: issue("ND-35") },
    {
      atMin: 53, who: NORI, kind: "decision", what: "ND-35: fix now",
      why: "Hardcoded colors break the dark palette, and one palette is the point of this task.",
      result: "Fixed in Badge. ND-35 is resolved.", link: issue("ND-35"),
    },
    {
      atMin: 55, who: NORI, kind: "decision", what: "ND-36: deferred",
      why: "The secondary button belongs to the hover colors task, which has its own run.",
      result: "ND-36 stays open and is linked to that task.", link: issue("ND-36"),
    },
    { atMin: 56, who: NORI, kind: "action", what: "Handed feature flags and the gallery to Refactor", result: "Refactor started.", link: null },
    { atMin: 61, who: NORI, kind: "blocker", what: "Asked where the component gallery should open", result: "Waiting for your answer.", link: CHAT },
  ]),
  "run-108": journal([
    {
      atMin: 0, who: FERN, kind: "decision", what: "Route: kept Reproduce",
      why: "The task is a bug: five alerts play five chimes. A failing test comes first.",
      result: "Reproduce started.", link: PLAN,
    },
    { atMin: 6, who: ORBIT, kind: "action", what: "Reproduced the bug", result: "5 events play 5 overlapping chimes.", link: null },
    { atMin: 7, who: FERN, kind: "action", what: "Handed the fix to Implement", result: "Commit e07c3d2.", link: null },
    {
      atMin: 17, who: FERN, kind: "decision", what: "Sent the burst queue to Refactor before Verify",
      why: "The fix keeps every pending chime in memory. Restructuring is cheaper now than after review.",
      result: "Refactor started.", link: null,
    },
    {
      atMin: 22, who: FERN, kind: "decision", what: "Kept the replay at 50,000 notifications",
      why: "A smaller replay would not show whether the queue grows without bound.",
      result: "The replay ran in the test container.", link: STREAM,
    },
    {
      atMin: 31, who: FERN, kind: "blocker", what: "Container stopped: out of memory",
      result: "The test used 4.0 GB of the 4 GB limit. Refactor handed over no commit. I cannot raise the limit myself.", link: STREAM,
    },
  ]),
  "run-103": journal([
    {
      atMin: 0, who: FERN, kind: "decision", what: "Route: kept Reproduce",
      why: "The task fixes wrong totals, so a failing fixture comes first.",
      result: "Reproduce started.", link: PLAN,
    },
    {
      atMin: 9, who: FERN, kind: "decision", what: "Changed the plan to version 2",
      why: "Checking currency before the transaction avoids holding write locks on large statements.",
      result: "Implement followed version 2. The report lists the deviation.", link: PLAN_2,
    },
    {
      atMin: 14, who: FERN, kind: "decision", what: "Sent the work back from Verify to Implement",
      why: "Two parser tests failed on empty rows.",
      result: "Round 2 started.", link: null,
    },
    {
      atMin: 20, who: FERN, kind: "decision", what: "Left out the benchmark for files over 50 MB",
      why: "The CI container caps fixtures at 25 MB. Verified up to 10,000 rows locally.",
      result: "The report lists it as not checked.", link: null,
    },
    { atMin: 27, who: RUNE, kind: "action", what: "Reported findings on the error messages", result: "Two findings, GC-9 and GC-10.", link: ISSUES },
    {
      atMin: 29, who: FERN, kind: "decision", what: "Sent the work back from Review to Implement",
      why: "The reviewer is right: a generic error hides which currency code is malformed. P1, fix now.",
      result: "Round 3 started. The finding is fixed.", link: ISSUES,
    },
    {
      atMin: 30, who: FERN, kind: "decision", what: "Declined a finding: split the validator into two files",
      why: "Not a problem. The file is short and the split is a style preference outside the plan.",
      result: "No change. Marked as not useful.", link: ISSUES,
    },
    { atMin: 41, who: FERN, kind: "action", what: "Opened PR #218", result: "14 of 14 checks pass. Waiting for your review.", link: null },
  ]),
};
