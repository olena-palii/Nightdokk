import type { LogEntry, Manager } from "@/domain/managers";
import { ARCHIVED_MANAGERS } from "./archivedManagers";
import { STATEMENT_PROOFS } from "./managerProofs";

type Line = readonly [day: string, time: string, by: string, kind: LogEntry["kind"], what: string, result: string];

const log = (lines: readonly Line[]): LogEntry[] =>
  lines.map(([day, time, by, kind, what, result], index) => ({ id: `log-${String(index)}`, day, time, by, kind, what, result }));

const STATEMENT_IMPORT: Manager = {
  id: "statement-import", name: "Statement import", emoji: "🏦", projectId: "grand-capital", boardId: "brd-2",
  goal: "A bank statement in any of three currencies imports without manual fixes.",
  profile: "Feature lead", overrides: { maxRuns: 3 }, approver: "auto",
  criteria: [
    { text: "A large statement imports without freezing the page", proofId: "proof-3" },
    { text: "A refund is matched with its purchase", proofId: "proof-2" },
    { text: "Account names show in transfers", proofId: "proof-1" },
    { text: "A row with two currencies is rejected with its row number", proofId: "proof-5" },
    { text: "Totals match the bank's to the cent", proofId: "proof-4" },
  ],
  outOfScope: ["PDF statements", "Automatic categories", "Changes to old imports"],
  regularWork: [],
  log: log([
    ["2026-12-13", "09:21", "run-105", "blocker", "Does not know how to round converted amounts in GC-19.", "Waits for your answer. The manager recommends B."],
    ["2026-12-13", "09:02", "Manager", "proof", "Account names show in transfers.", "14 of 14 test transfers, see proof-1."],
    ["2026-12-13", "08:47", "run-114", "event", "Got the answer.", "Works on GC-7 again."],
    ["2026-12-13", "08:45", "Manager", "decision", "Answered run-114: rows with the same bank reference are one transfer.", "The rule was already in the task GC-7."],
    ["2026-12-13", "08:41", "run-114", "blocker", "Asked when two rows count as duplicates.", "Work on GC-7 stopped."],
    ["2026-12-12", "18:52", "Manager", "decision", "Made GC-15 wait for GC-6, because it reads the totals that GC-6 changes.", "GC-15 waits for GC-6."],
    ["2026-12-12", "18:40", "Manager", "event", "Started GC-5, GC-7 and GC-8.", "3 runs, the limit of this manager."],
    ["2026-12-12", "18:31", "You", "yours", "PDF statements stay out of scope.", "The plan did not change."],
    ["2026-12-11", "13:20", "Manager", "event", "GC-13 and GC-14 are done.", "Both are merged."],
    ["2026-12-05", "14:15", "Manager", "proof", "A refund is matched with its purchase.", "See proof-2."],
    ["2026-12-05", "11:18", "Manager", "decision", "Gave GC-13 to the Double review profile, because it changes money.", "Rule 1 of run-routing."],
    ["2026-12-01", "17:40", "Manager", "proof", "A large statement imports without freezing the page.", "See proof-3."],
    ["2026-12-01", "09:10", "Manager", "event", "Started GC-11 and GC-12.", "Nothing blocked them."],
  ]),
  proofs: STATEMENT_PROOFS,
  questions: [
    {
      question: "Should old statements be checked against the bank too?", reason: "Needed for GC-15. No work waits for it yet.",
      options: ["Only new statements", "New ones, and the last three months", "Every statement"],
      recommended: { option: "B", reason: "It finds old mistakes in the reports you still use, and takes one run." },
    },
    {
      question: "How should the export round converted amounts?", reason: "GC-19 waits for it.",
      options: ["Round each line", "Keep every decimal, and round the total", "Export both amounts"],
      recommended: { option: "B", reason: "The total then matches the bank's to the cent." },
    },
    {
      question: "What do we show when a transfer has no account name?", reason: "Found in GC-8. The IBAN shows for now, so nothing is broken.",
      options: ["The IBAN", "The last four digits of the IBAN", "“No name”, and the IBAN after a tap"],
      recommended: { option: "A", reason: "You can still tell two transfers apart." },
    },
  ],
};

const RUN_RELIABILITY: Manager = {
  id: "run-reliability", name: "Run reliability", emoji: "🛟", projectId: "nightdokk", boardId: "brd-1",
  goal: "A run survives a crash, a slow provider or a full disk without losing work.",
  profile: "Feature lead", overrides: {}, approver: "auto",
  criteria: [
    { text: "A provider that does not answer does not stop a run", done: true },
    { text: "Every event is in the log before the API replies", done: true },
    { text: "Old worktrees and stuck git commands clean up by themselves", done: true },
    { text: "A backup made during writes opens without errors" },
    { text: "A container sees only the folders it needs" },
  ],
  outOfScope: ["Runs on several computers", "New providers"],
  regularWork: [],
  log: log([
    ["2026-12-13", "08:30", "Manager", "event", "Started ND-26.", "Nothing blocked it."],
    ["2026-12-13", "08:24", "Manager", "decision", "Did not start ND-27 yet, because ND-26 changes the same container settings.", "ND-27 can start after ND-26."],
    ["2026-12-12", "16:20", "Manager", "event", "ND-54 and ND-55 are done.", "Both are merged."],
  ]),
  proofs: [],
  questions: [{
    question: "How long do we keep a worktree after a crash?", reason: "Needed for ND-27. No work waits for it yet.",
    options: ["One day", "One week", "Until you delete it"],
    recommended: { option: "B", reason: "You see a crash from Friday on Monday, and the disk does not fill up." },
  }, {
    question: "May old logs be deleted?", reason: "The logs of all runs take 3 GB.",
    options: ["After 30 days", "After a year", "Never"],
    recommended: { option: "A", reason: "The report of a run stays, and it says what happened." },
  }, {
    question: "How often may a run try a provider again?", reason: "Each try can cost tokens.",
    options: ["Three times", "Until it answers"],
    recommended: { option: "A", reason: "A provider that is down for long does not answer the tenth time either." },
  }, {
    question: "Should a run that failed at night start again by itself?", reason: "Needed for ND-27.",
    options: ["Yes, once", "No, wait for me"],
    recommended: { option: "A", reason: "Most night failures are a provider that did not answer." },
  }, {
    question: "Where should the component gallery open?", reason: "ND-6 waits for it.",
    options: ["At its own address", "In the sidebar of the app"],
    recommended: { option: "A", reason: "The gallery is for development, not for daily use." },
  }],
};

const NOTIFICATION_CHIMES: Manager = {
  id: "notification-chimes", name: "Notification chimes", emoji: "🔔", projectId: "orbit-audio", boardId: "brd-5",
  goal: "A burst of notifications plays one chime that never clips.",
  profile: "Feature lead", overrides: {}, approver: "auto",
  criteria: [{ text: "A chime never clips" }, { text: "A burst plays one chime" }, { text: "The volume follows the settings" }],
  outOfScope: ["New sounds"],
  regularWork: [],
  log: log([
    ["2026-12-13", "08:58", "run-108", "blocker", "The container ran out of memory while it grouped notifications.", "Work on OA-4 stopped."],
    ["2026-12-13", "08:02", "Manager", "decision", "Gave OA-5 to the Low cost profile, because it changes one small file.", "Rule 3 of run-routing."],
    ["2026-12-13", "08:00", "Manager", "event", "Started OA-3, OA-4 and OA-5.", "Nothing blocked them."],
  ]),
  proofs: [],
  questions: [
    {
      question: "Is the chime that plays twice on wake a bug or a feature?", reason: "OA-7 waits for it.",
      options: ["A bug: reproduce it with a failing test first", "A feature: there is nothing to reproduce"],
      recommended: { option: "A", reason: "A chime that plays twice was never wanted." },
    },
    {
      question: "May the agent start from its plan to mute chimes during screen sharing?", reason: "OA-8 waits for it.",
      options: ["Yes, start", "No, change the plan first"],
      recommended: { option: "A", reason: "The plan checks the result with tests and screenshots." },
    },
  ],
};

interface Permanent {
  id: string;
  name: string;
  emoji: string;
  goal: string;
  criteria: Manager["criteria"];
  outOfScope: Manager["outOfScope"];
  regularWork: Manager["regularWork"];
  proofs: Manager["proofs"];
  questions: Manager["questions"];
  log: readonly Line[];
}

const permanent = ({ log: lines, ...rest }: Permanent): Manager => ({
  ...rest,
  projectId: null, boardId: null, profile: rest.name, overrides: {}, approver: "auto",
  log: log(lines),
});

const PERMANENT_MANAGERS: readonly Manager[] = [
  permanent({
    id: "documentation", name: "Documentation", emoji: "📚",
    goal: "The docs of every project say what the code does today.",
    criteria: [
      { text: "Every merged pull request is checked against the docs within a day", done: true },
      { text: "No link in the docs is broken", proofId: "proof-1" },
    ],
    outOfScope: ["Explaining how a feature works inside", "Comments in the code"],
    proofs: [{
      id: "proof-1", title: "Links in the docs", refs: "run-096", state: "proven",
      claim: "All 412 links in the docs of three projects open.",
      evidence: { kind: "command", output: "$ npm run check:links\n\n nightdokk     268 links, 0 broken\n grand-capital 97 links, 0 broken\n orbit-audio   47 links, 0 broken" },
    }],
    questions: [{
      question: "Should the docs of archived projects stay up to date too?", reason: "No work waits for it yet.",
      options: ["No, only active projects", "Yes, once a month"],
      recommended: { option: "A", reason: "Nobody reads them, and every check costs tokens." },
    }],
    regularWork: [
      { work: "Read a merged pull request and fix the docs it makes wrong", when: "After a pull request merges", lastDone: "12 Dec, 16:35" },
      { work: "Check that links in the docs work", when: "Every Friday", lastDone: "11 Dec, 09:00" },
    ],
    log: [["2026-12-12", "16:35", "Manager", "event", "Checked the docs after run-096.", "Nothing to change."]],
  }),
  permanent({
    id: "prevention", name: "Prevention", emoji: "🛡️",
    goal: "A problem that came up twice does not come up a third time.",
    criteria: [
      { text: "Every issue that came back has a rule or a test", done: true },
      { text: "No issue came back three times this month" },
    ],
    outOfScope: ["Fixing the issues themselves"],
    proofs: [],
    questions: [],
    regularWork: [{ work: "Find issues that came back and suggest a rule", when: "Every Monday", lastDone: "7 Dec, 09:00" }],
    log: [["2026-12-07", "09:00", "Manager", "event", "Read the issues of the week.", "Two tags came back: contrast and ui-tokens."]],
  }),
];

export const INITIAL_MANAGERS: readonly Manager[] = [
  STATEMENT_IMPORT,
  RUN_RELIABILITY,
  NOTIFICATION_CHIMES,
  ...PERMANENT_MANAGERS,
  ...ARCHIVED_MANAGERS,
];
