import { SMALL_BOARDS, SMALL_TASKS } from './smallTasks';
import { withSeededVerdict } from "./managerViews";
import type {
  Board,
  BoardTask,
  ExperimentRecord,
  Note,
  PrototypeProject,
  ProviderLimit,
  Run,
  Ticket,
} from "@/domain/types";
import { newTicket } from "@/domain/tickets";
import { NIGHTDOKK_FOLDER, projectPath } from "@/domain/newProject";
import { CREATED_RUNS } from "./createdRuns";
import { PLANNING_RUNS } from "./planningRuns";
import { CONFLICT_RUNS } from "./conflictRuns";
import { LIMIT_RUNS } from "./limitRuns";
import { FALLBACK_RUNS } from "./fallbackRuns";
import { EXTERNAL_SESSIONS } from "./externalSessions";
import { JOB_RUNS } from "./jobRuns";
import { ORCHESTRATOR_RUNS } from "./orchestratorRuns";
import { MANAGER_TASKS } from "./managerTasks";
import { RELEASE_STORY, RELEASE_TASKS } from "./releaseTasks";
import { PAST_RUNS } from "./pastRuns";
import { withAgentSessions } from "./agentSessions";
import { FINISHED_TASKS, QUEUED_RUNS, WAITING_TASKS } from "./homeRuns";

export const VAULT_NAME = "Nightdokk-Vault";

export const INITIAL_PROJECTS: PrototypeProject[] = [
  {
    id: "nightdokk",
    name: "Nightdokk",
    key: "ND",
    repoPath: NIGHTDOKK_FOLDER,
    worktreesRoot: "~/Projects/worktrees/nightdokk",
    icon: "Layers",
    paletteId: null,
  },
  {
    id: "grand-capital",
    name: "GrandCapital",
    key: "GC",
    repoPath: projectPath("grand-capital"),
    worktreesRoot: "~/Projects/worktrees/grand-capital",
    icon: "ChartLine",
    paletteId: "mist",
  },
  {
    id: "orbit-audio",
    name: "OrbitAudio",
    key: "OA",
    repoPath: projectPath("orbit-audio"),
    worktreesRoot: "~/Projects/worktrees/orbit-audio",
    icon: "Headphones",
    paletteId: "heather",
  },
];

export const INITIAL_LIMITS: ProviderLimit[] = [
  {
    provider: "claude",
    windows: [
      { kind: "5h", remainingPct: 68, resetsIn: "1h 42m" },
      { kind: "7d", remainingPct: 84, resetsIn: "3d 11h" },
    ],
  },
  {
    provider: "codex",
    windows: [
      { kind: "5h", remainingPct: 0, resetsIn: "24m" },
      { kind: "7d", remainingPct: 52, resetsIn: "4d 02h" },
    ],
    reachedResetsIn: "24m",
    reachedUntil: "19:40",
  },
  {
    provider: "antigravity",
    windows: null,
  },
];

export const INITIAL_RUNS: Run[] = withAgentSessions([...ORCHESTRATOR_RUNS, ...JOB_RUNS, ...CREATED_RUNS, ...PLANNING_RUNS, ...CONFLICT_RUNS, ...LIMIT_RUNS, ...FALLBACK_RUNS, ...EXTERNAL_SESSIONS, ...PAST_RUNS, ...QUEUED_RUNS]).map(withSeededVerdict);

export const INITIAL_BOARDS: Board[] = [
  { id: "brd-1", key: "ND-3", projectId: "nightdokk", name: "Prototype Refactor" },
  { id: "brd-3", key: "ND-29", projectId: "nightdokk", name: "Release v0.2" },
  { id: "brd-4", key: "ND-31", projectId: "nightdokk", name: "UI Polish" },
  { id: "brd-2", key: "GC-3", projectId: "grand-capital", name: "Statement Importer" },
  { id: "brd-5", key: "OA-1", projectId: "orbit-audio", name: "Audio Engine" },
  { id: "brd-arch-1", key: "ND-1", projectId: "nightdokk", name: "Prototype v0.1 Spike", archived: true },
  { id: "brd-arch-2", key: "GC-1", projectId: "grand-capital", name: "CSV Parser PoC", archived: true },
  ...SMALL_BOARDS,
];

const STORIES: readonly Parameters<typeof newTicket>[0][] = [
  {
    id: "st-1",
    key: "ND-4",
    boardId: "brd-1",
    title: "Modular Feature Architecture",
    versions: [
      { text: "Split the prototype into small features, so that one change touches one folder.", author: "You", at: "2026-12-02 10:15" },
    ],
    relatedTo: ["st-3"],
  },
  { id: "st-3", key: "ND-9", boardId: "brd-1", title: "Visual Gallery & Theme Tokens" },
  { id: "st-4", key: "ND-12", boardId: "brd-1", title: "Full-Page Review & Screenshot Diff" },
  { id: "st-5", key: "ND-17", boardId: "brd-1", title: "Attention Center & Quick Capture",
    comments: [
      { id: "cmt-d12a", kind: "note", author: "Lead", createdMinAgo: 300, text: "The run leaves the list only when it starts to work again, not right after Send. Otherwise a lost answer would go unnoticed. See run-113." },
      { id: "cmt-d12b", kind: "note", author: "Lead", createdMinAgo: 290, text: "The reply box grows to eight lines and then scrolls. A long answer hid the question on a phone." },
    ] },
  { id: "st-6", key: "ND-21", boardId: "brd-1", title: "Knowledge & Tag Prevention" },
  { id: "st-7", key: "ND-25", boardId: "brd-1", title: "Container Security & SQLite Hygiene" },
  { id: "st-2", key: "GC-4", boardId: "brd-2", title: "Multi-currency Validation" },
  { id: "st-8", key: "OA-2", boardId: "brd-5", title: "Notification Chimes" },
  { id: "st-9", key: "ND-32", boardId: "brd-4", title: "Secondary Buttons" },
  { id: "st-11", key: "GC-2", boardId: "brd-arch-2", title: "Import the Same File Twice", work: { kind: "human", column: "done" } },
  { id: "st-17", key: "GC-21", boardId: "brd-arch-2", title: "Group Statement Lines into Rows", work: { kind: "human", column: "done", wontDo: true },
    comments: [{ id: "cmt-d17", kind: "note", author: "Lead", createdMinAgo: 90, text: "Banks write the same merchant in too many ways. Half of the rows stayed apart, so the totals were wrong." }] },
  { id: "st-18", key: "ND-81", boardId: "brd-arch-1", title: "A separate app for the phone", work: { kind: "human", column: "done", wontDo: true },
    comments: [{ id: "cmt-d20", kind: "note", author: "Lead", createdMinAgo: 200, text: "The page in the browser already does everything I need on the phone." }] },
  { id: "st-19", key: "ND-82", boardId: "brd-3", title: "Sort the inbox with the keyboard" },
  { id: "st-20", key: "ND-83", boardId: "brd-3", title: "Answer a run with a picture" },
  { id: "st-21", key: "GC-22", boardId: "brd-2", title: "Remind me about a statement I have not imported" },
  RELEASE_STORY,
];

const INITIAL_STORIES = STORIES.map((story) => newTicket({ ...story, type: "story" }));

const STORY_TASKS: readonly Omit<BoardTask, "boardId">[] = [
  { id: "tsk-1", key: "ND-5", parentId: "st-1", title: "Centralize light/dark palette tokens", priority: "P1", waitsFor: [], work: { kind: "agent", runId: "run-111" } },
  { id: "tsk-2", key: "ND-6", parentId: "st-1", title: "Extract AI Limits header widget", priority: "P2", waitsFor: [], work: { kind: "agent", runId: "run-104" } },
  { id: "tsk-3", key: "ND-7", parentId: "st-1", title: "Build standalone component gallery", priority: "P1", waitsFor: [], work: { kind: "human", column: "review" } },
  { id: "tsk-4", key: "ND-8", parentId: "st-1", title: "Add Playwright visual smoke test", priority: "P3", waitsFor: ["tsk-3"], relatedTo: ["tsk-7"], work: { kind: "human", column: "backlog" },
    versions: [
      { text: "Open the Boards page in a browser and compare it with a saved screenshot.", author: "You", at: "2026-12-08 09:40" },
      { text: "Open every page of the prototype in a browser and compare it with a saved screenshot.\n\n## Done when\n\n- Every page has a screenshot", author: "Run agent", at: "2026-12-10 16:05" },
      { text: "Open every page of the prototype in a browser and compare it with a saved screenshot.\n\n## Done when\n\n- Every page has a screenshot in light and dark\n- A change of one pixel does not fail the test", author: "You", at: "2026-12-12 11:20" },
    ],
    comments: [
      { id: "cmt-1", kind: "must_check", author: "Run agent", createdMinAgo: 60, text: "Fonts load after the first paint. Check that the screenshot waits for them." },
      { id: "cmt-2", kind: "learned", author: "Run agent", createdMinAgo: 75, text: "Animations made two screenshots of the same page differ. Turning them off in the test fixed it." },
      { id: "cmt-3", kind: "note", author: "You", createdMinAgo: 180, text: "Start with the Boards page, it changes most often." },
    ] },
  { id: "tsk-6", key: "ND-10", parentId: "st-3", title: "Add Switch contrast in dark mode", priority: null, waitsFor: [], work: { kind: "human", column: "done" } },
  { id: "tsk-7", key: "ND-11", parentId: "st-3", title: "Add Full-Page Review gallery page", priority: "P2", waitsFor: [], work: { kind: "to_start" } },
  { id: "tsk-8", key: "ND-13", parentId: "st-4", title: "Render acceptance criteria checklist", priority: "P1", waitsFor: [], work: { kind: "agent", runId: "run-112" } },
  { id: "tsk-9", key: "ND-14", parentId: "st-4", title: "Add swipe comparison slider for MockShot", priority: "P3", waitsFor: [], work: { kind: "human", column: "done", wontDo: true } },
  { id: "tsk-10", key: "ND-15", parentId: "st-4", title: "Highlight P0/P1 findings in decision rail", priority: "P0", waitsFor: [], work: { kind: "agent", runId: "run-107" } },
  { id: "tsk-11", key: "ND-16", parentId: "st-4", title: "Persist reviewer PR decision state", priority: "P2", waitsFor: ["tsk-8", "tsk-10"], work: { kind: "human", column: "ready" } },
  { id: "tsk-12", key: "ND-18", parentId: "st-5", title: "Inline reply box for waiting_input runs", priority: "P0", waitsFor: [], work: { kind: "agent", runId: "run-113" },
    versions: [{ text: "Answer a run without leaving the inbox. The reply box looks and works as in design-12.", author: "You", at: "2026-12-09 10:15" }] },
  { id: "tsk-13", key: "ND-19", parentId: "st-5", title: "Quick capture form in top bar", priority: "P2", waitsFor: [], work: { kind: "human", column: "doing" },
    comments: [{ id: "cmt-4", kind: "note", author: "You", createdMinAgo: 90, text: "Give it the same keys as the reply box in design-12." }] },
  { id: "tsk-14", key: "ND-20", parentId: "st-5", title: "Keyboard shortcut for inbox triage", priority: "P3", waitsFor: ["tsk-13"], work: { kind: "to_start" } },
  { id: "tsk-15", key: "ND-22", parentId: "st-6", title: "Status filter chips for Obsidian notes", priority: null, waitsFor: [], work: { kind: "human", column: "done" } },
  { id: "tsk-16", key: "ND-23", parentId: "st-6", title: "Track tag recurrence after prevention measure", priority: "P2", waitsFor: [], work: { kind: "human", column: "doing" } },
  { id: "tsk-17", key: "ND-24", parentId: "st-6", title: "Link knowledge notes to run artifacts", priority: null, waitsFor: ["tsk-15"], work: { kind: "human", column: "backlog" } },
  { id: "tsk-18", key: "ND-26", parentId: "st-7", title: "Verify VACUUM INTO under concurrent writers", priority: "P1", waitsFor: [], work: { kind: "agent", runId: "session-57" } },
  { id: "tsk-19", key: "ND-27", parentId: "st-7", title: "Audit container mount exclusions", priority: "P1", waitsFor: [], work: { kind: "human", column: "ready" } },
  { id: "tsk-5", key: "GC-5", parentId: "st-2", title: "Reject mixed-currency CSV rows", priority: "P0", waitsFor: [], work: { kind: "agent", runId: "run-103" } },
  { id: "tsk-20", key: "ND-33", parentId: "st-9", title: "Unify hover colors on secondary buttons", priority: "P4", waitsFor: [], work: { kind: "agent", runId: "run-110" } },
  { id: "tsk-21", key: "OA-3", parentId: "st-8", title: "Tune chime envelope to prevent clipping", priority: "P1", waitsFor: [], work: { kind: "agent", runId: "session-41" } },
  { id: "tsk-22", key: "OA-4", parentId: "st-8", title: "Debounce rapid notification bursts", priority: "P2", waitsFor: [], work: { kind: "agent", runId: "run-108" } },
  { id: "tsk-23", key: "OA-5", parentId: "st-8", title: "Add volume slider to chime settings", priority: "P3", waitsFor: [], work: { kind: "agent", runId: "run-109" } },
  { id: "tsk-24", key: "OA-6", parentId: "st-8", title: "Fade out long chimes", priority: null, waitsFor: [], work: { kind: "agent", runId: "run-121" } },
  { id: "tsk-25", key: "OA-7", parentId: "st-8", title: "Fix chime playing twice on wake", priority: "P0", waitsFor: [], work: { kind: "agent", runId: "run-122" } },
  {
    id: "tsk-26",
    key: "OA-8",
    parentId: "st-8",
    title: "Mute chimes during screen sharing",
    priority: "P2",
    waitsFor: ["tsk-22"],
    work: { kind: "agent", runId: "run-123" },
  },
  { id: "tsk-29", key: "GC-6", type: "bug", parentId: "st-2", title: "Fix rounding on multi-currency statement exports", priority: "P1", waitsFor: ["tsk-5"], work: { kind: "human", column: "backlog" } },
  { id: "tsk-27", key: "GC-7", type: "bug", parentId: "st-2", title: "Fix duplicate rows after re-import", priority: "P1", waitsFor: [], work: { kind: "agent", runId: "run-114" } },
  { id: "tsk-28", key: "GC-8", parentId: "st-2", title: "Show account names in transfers", priority: "P2", waitsFor: [], work: { kind: "agent", runId: "run-115" } },
  { id: "tsk-120", key: "GC-16", parentId: "st-2", title: "Group statement lines by merchant", priority: "P3", waitsFor: [], work: { kind: "agent", runId: "run-120" } },
  { id: "tsk-123", key: "GC-19", type: "bug", parentId: "st-2", title: "Choose how to round converted amounts", priority: "P1", waitsFor: [], work: { kind: "agent", runId: "run-105" } },
  ...MANAGER_TASKS,
];

const CSV_PARSER_TASKS: readonly BoardTask[] = [
  { id: "tsk-121", key: "GC-17", boardId: "brd-arch-2", parentId: "st-11", title: "Make the transfer import idempotent", priority: "P1", waitsFor: [], work: { kind: "agent", runId: "run-061" } },
  { id: "tsk-122", key: "GC-18", boardId: "brd-arch-2", parentId: "st-11", title: "Store amounts in minor units", priority: "P1", waitsFor: ["tsk-121"], work: { kind: "agent", runId: "run-064" } },
];

const BOARD_OF_STORY = new Map(INITIAL_STORIES.map(({ id, boardId }) => [id, boardId]));

export const INITIAL_TASKS: BoardTask[] = [
  ...STORY_TASKS.map((task) => {
    const boardId = task.parentId ? BOARD_OF_STORY.get(task.parentId) : undefined;
    if (!boardId) throw new Error(`Task ${task.id} has no board`);
    return { ...task, boardId };
  }),
  ...RELEASE_TASKS,
  ...CSV_PARSER_TASKS,
  ...FINISHED_TASKS,
  ...WAITING_TASKS,
  ...SMALL_TASKS,
];

export const INITIAL_TICKETS: Ticket[] = [...INITIAL_STORIES, ...INITIAL_TASKS];

export const INITIAL_NOTES: Note[] = [
  {
    id: "note-3",
    path: "Discovery/give-your-agent-a-goal.md",
    title: "Give your agent a goal, and let it be creative",
    properties: {
      source_type: "video",
      status: "extracted",
      author: [],
      link: "https://www.youtube.com/shorts/fn3iRGgRuWU",
      image: "https://i.ytimg.com/vi/fn3iRGgRuWU/hqdefault.jpg",
      rating: null,
      competency: "agentic-workflows",
      tags: ["agentic-workflows", "verification", "benchmark", "hill-climbing", "performance", "scorecard"],
      created: "2026-12-12T21:40:00Z",
      updated: "2026-12-13T08:15:00Z",
    },
    body: "## Key points\n\n- Give the agent a measurable goal and a scorecard, not step-by-step instructions.\n- Let it try several approaches and keep the one that scores best.\n- Verification is what makes the freedom safe: run the benchmark after every change.\n\n## Try in Nightdokk\n\nA Verify stage that reports a score per round, so `hill-climbing` shows in the run.",
    runIds: [],
  },
  {
    id: "note-4",
    path: "Discovery/context-engineering-for-agents.md",
    title: "Context engineering for coding agents",
    properties: {
      source_type: "article",
      status: "to-read",
      author: ["Anthropic"],
      link: "https://www.anthropic.com/engineering",
      rating: 4,
      tags: ["context", "agentic-workflows"],
      created: "2026-12-12T10:05:00Z",
    },
    body: "Clipped with the Obsidian web clipper. Read it and pull out what changes how our agents get rules and skills.",
    runIds: [],
  },
  {
    id: "note-5",
    path: "Dictionary/hill-climbing.md",
    title: "Hill climbing",
    properties: {
      aliases: ["hill-climb"],
      tags: ["ai-terms", "evaluation"],
      created: "2026-12-10",
      updated: "2026-12-13",
    },
    body: "Improving a system step by step against a fixed score: change one thing, measure, keep the change only if the score went up.\n\nSee [[Give your agent a goal, and let it be creative]].",
    runIds: [],
  },
  {
    id: "note-6",
    path: "Dictionary/agent-harness.md",
    title: "Agent harness",
    properties: {
      aliases: ["harness"],
      tags: ["ai-terms"],
      created: "2026-12-09",
    },
    body: "The code around a model that turns it into an agent: the loop, the tools, the context it gets, and the limits it runs within.",
    runIds: [],
  },
  {
    id: "note-7",
    path: "Notes/reviewing-agent-prs.md",
    title: "How I review an agent's pull request",
    properties: { tags: ["review", "habits"], created: "2026-12-11T19:20:00Z", updated: "2026-12-12T22:02:00Z" },
    body: "1. Read the report and the proof first, then the diff.\n2. Check what was **not** checked.\n3. Ask for one change at a time, so the next round is easy to compare.\n\n```mermaid\nflowchart LR\n  Report --> Proof --> Diff\n  Diff -->|looks right| Approve\n  Diff -->|one thing is off| Request[Request one change]\n  Request --> Report\n```",
    runIds: ["run-104"],
  },
  {
    id: "note-8",
    path: "_templates/discovery.md",
    title: "Discovery template",
    properties: { source_type: "", status: "new", link: "", tags: [] },
    body: "## Key points\n\n## Try in Nightdokk",
    runIds: [],
  },
];

export const INITIAL_EXPERIMENTS: ExperimentRecord[] = [
  {
    id: "exp-1",
    title: "Strict ESLint + palette token lint before reviewer handoff",
    category: "ci-tooling",
    status: "active",
    startAt: "2026-12-12T14:00",
    projectIds: ["nightdokk", "grand-capital"],
    agentTags: ["coder", "reviewer", "claude"],
    issueTags: ["ui-tokens", "contrast"],
    focusMetrics: ["issue:ui-tokens", "review_rejections", "errors"],
    notes: "Verify whether pre-review token checks prevent hardcoded hex regressions.",
  },
  {
    id: "exp-2",
    title: "Cap retry loops at 2 attempts before escalating to waiting_input",
    category: "workflow",
    status: "active",
    startAt: "2026-12-13T08:30",
    projectIds: ["orbit-audio", "nightdokk"],
    agentTags: [
      "coder",
      "codex",
      "planner",
      "verifier",
      "reviewer",
      "triage",
      "architect",
      "security-audit",
      "claude",
      "worktree-sync",
      "local-runner",
    ],
    issueTags: [
      "agent-loop",
      "audio",
      "retry-budget",
      "tool-timeout",
      "stalled-worker",
      "waiting-input",
      "webaudio-context",
      "rate-limit-backoff",
      "mcp-handshake",
      "stream-flush",
      "oom-guard",
      "lock-contention",
    ],
    notes: "Measures reduction in wasted tokens on stalled WebAudio runs.",
    focusMetrics: ["avg_tokens", "avg_rounds", "issue:agent-loop"],
  },
  {
    id: "exp-3",
    title: "Use planner agent before coder handoff on multi-file tasks",
    category: "agent",
    status: "scheduled",
    startAt: "2026-12-13T09:15",
    projectIds: ["nightdokk"],
    agentTags: ["planner", "claude"],
    issueTags: [],
    focusMetrics: ["review_rejections", "avg_rounds", "completion_rate"],
    notes: "Workflow/cost experiment tracking agent runs without targeting specific issue tags.",
  },
  {
    id: "exp-4",
    title: "Enforce SQLite WAL busy_timeout=5000ms across worker adapters",
    category: "rules",
    status: "success",
    startAt: "2026-12-08T10:00",
    endAt: "2026-12-12T18:00",
    projectIds: ["nightdokk"],
    agentTags: ["coder", "verifier"],
    issueTags: ["sqlite-lock"],
    focusMetrics: ["issue:sqlite-lock", "errors", "completion_rate"],
    notes: "Zero SQLITE_BUSY failures observed across 40 concurrent control-plane runs.",
  },
  {
    id: "exp-5",
    title: "Auto-compact context at 65% window before running test suite",
    category: "model",
    status: "failed",
    startAt: "2026-12-09T11:30",
    endAt: "2026-12-11T17:15",
    projectIds: ["grand-capital", "nightdokk"],
    agentTags: ["coder", "codex"],
    issueTags: ["agent-loop", "contrast"],
    focusMetrics: ["issue:contrast", "avg_tokens", "review_rejections"],
    notes: "Early compaction dropped recent diff context and increased lint/test retries.",
  },
  {
    id: "exp-6",
    title: "Skip typecheck step on CSS-only theme token edits",
    category: "ci-tooling",
    status: "canceled",
    startAt: "2026-12-10T09:00",
    endAt: "2026-12-10T14:20",
    projectIds: ["nightdokk", "orbit-audio"],
    agentTags: ["verifier", "claude"],
    issueTags: ["typecheck-cache"],
    notes: "Canceled after deciding full npm run check:frontend stays mandatory on every edit.",
  },
];
