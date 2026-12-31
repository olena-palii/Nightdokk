import { seedReport } from "./runReports";
import type { Run } from "@/domain/types";
import { planArtifact } from "@/domain/planning";
import { STREAM_ARTIFACTS } from "./runArtifacts";
import { createRun } from "./createRun";

export const JOB_RUNS: Run[] = [
  {
    id: "session-57",
    ...seedReport("session-57"),
    kind: "job",
    projectId: "nightdokk",
    title: "SQLite WAL backup verification under concurrent writes",
    workflow: null,
    model: "claude-opus", modelVersion: "5.6", effort: "high",
    status: { state: "running" },
    stage: "verify",
    skippedStages: ["reproduce"],
    now: "Running hypothesis property tests on backup snapshots",
    question: null,
    events: [],
    maxRounds: 7,
    budget: { unit: "usd", max: 0.6 },
    proof: { reproduce: null, verify: null },
    worktreeRemoved: false,
    diffTruncated: false,
    commits: [
      { sha: "7e31c44", message: "test: 50 concurrent writers against VACUUM INTO" },
    ],
    artifacts: [
      planArtifact([
        "Start a continuous writer against a temporary WAL database.",
        "Create a backup with VACUUM INTO while writes continue.",
        "Reopen the backup and verify integrity and committed row counts.",
      ]),
      ...STREAM_ARTIFACTS,
    ],
    branch: "chore/sqlite-backup-check",
    base: "main",
    worktree: "~/Projects/worktrees/nightdokk/sqlite-backup",
    head: "7e31c44",
    loops: [
      { from: "verify", to: "implement", reason: "Snapshot missed writes committed during the backup", atMin: 5 },
    ],
    tags: ["sqlite", "reliability"],
    updatedMinAgo: 1,
    elapsedSec: 492,
    contextPercent: 37,
    pr: null,
    steps: [
      { id: "s1", label: "Run concurrent backup test", model: "claude-opus", modelVersion: "5.6", effort: "high", agent: "autonomous", state: "running", attempts: 2, minutes: 8, tokens: 88_400, costUsd: 0.52 },
    ],
    stream: [
      { stage: "verify", minutesAgo: 14, at: "02:25:08", kind: "text", text: "The backup opens cleanly with one writer. I’m increasing concurrency now." },
      { stage: "verify", minutesAgo: 13, at: "02:26:10", kind: "message", text: "Make sure the test uses real WAL files.", files: [], delivery: "sent" },
      { stage: "verify", minutesAgo: 11, at: "02:28:33", kind: "text", text: "I created a temporary database and confirmed WAL mode before starting the writers. Each writer has its own connection." },
      { stage: "verify", minutesAgo: 9, at: "02:30:25", kind: "message", text: "How will you detect a partial transaction?", files: [], delivery: "sent" },
      { stage: "verify", minutesAgo: 8, at: "02:31:42", kind: "text", text: "Each transaction inserts a pair of rows. A snapshot can include both or neither. A single row would fail the check." },
      { stage: "verify", minutesAgo: 6, at: "02:33:19", kind: "message", text: "Also check the integrity of each restored copy.", files: [], delivery: "sent" },
      { stage: "verify", minutesAgo: 5, at: "02:34:11", kind: "text", text: "I added PRAGMA integrity_check on a fresh connection to each restored database." },
      { stage: "verify", minutesAgo: 3, at: "02:36:08", kind: "message", text: "Run the full backup suite now.", files: [], delivery: "sent" },
      { stage: "verify", minutesAgo: 2, at: "02:37:27", kind: "bash", text: "uv run pytest backend/tests/test_backup.py", call: { id: "call-102-1", status: "running", output: "backend/tests/test_backup.py::test_backup_during_writes PASSED\nbackend/tests/test_backup.py::test_backup_under_lock " } },
      { stage: "verify", minutesAgo: 1, at: "02:38:52", kind: "text", text: "I’m checking each snapshot against the last committed transaction. I’ll flag any missing rows or lock errors." },
    ],
    findings: [],
    files: [{ path: "backend/tests/test_backup.py", added: 55, removed: 4, uncommitted: true }],
    review: {
      summary: "Verifying SQLite Online Backup API (VACUUM INTO) under 50 concurrent writer threads.",
      criteria: [
        { text: "Zero SQLITE_BUSY failures across 50 iterations", met: true, evidence: "test_backup.py" },
      ],
      blocks: [{ kind: "criteria" }],
    },
  },
  {
    id: "session-41",
    ...seedReport("session-41"),
    kind: "job",
    projectId: "orbit-audio",
    title: "Tune notification chime envelope to prevent clipping",
    workflow: null,
    model: "gpt-sol", modelVersion: "6.2", effort: "medium",
    status: { state: "paused_limit", resumeAt: "03:18" },
    stage: "implement",
    skippedStages: [],
    now: "Paused on Codex 5h quota limit; auto-resumes at 03:18",
    question: null,
    events: [
      { atMin: 76, kind: "limit", label: "Codex 5h limit reached, resumes 03:18" },
    ],
    maxRounds: 7,
    budget: { unit: "tokens", max: 120_000 },
    proof: {
      reproduce: {
        command: "npm run test -- chime-envelope",
        expected: "No sample above -1 dBFS",
        actual: "Peak of +2.3 dBFS on short chimes",
      },
      verify: null,
    },
    worktreeRemoved: false,
    diffTruncated: false,
    commits: [
      { sha: "3f80a11", message: "fix: ramp gain down before stopping the oscillator" },
    ],
    artifacts: [
      planArtifact([
        "Capture peak levels for closely spaced notification chimes.",
        "Adjust the attack and release to avoid clipping.",
        "Listen to isolated and overlapping alerts at maximum volume.",
      ]),
      ...STREAM_ARTIFACTS,
    ],
    branch: "fix/chime-envelope",
    base: "main",
    worktree: "~/Projects/worktrees/orbit-audio/chime-envelope",
    head: "3f80a11",
    loops: [
      { from: "verify", to: "implement", reason: "Peak amplitude still above -1 dBFS", atMin: 28 },
      { from: "verify", to: "implement", reason: "Click artifact returned on short chimes", atMin: 55 },
    ],
    tags: ["audio", "quota"],
    updatedMinAgo: 12,
    elapsedSec: 4680,
    contextPercent: 61,
    pr: null,
    steps: [
      { id: "s1", label: "Adjust WebAudio gain ramp", model: "gpt-sol", modelVersion: "6.2", effort: "medium", agent: "coder", state: "waiting", attempts: 3, minutes: 78, tokens: 95_000, costUsd: null },
    ],
    stream: [
      { stage: "implement", minutesAgo: 12, at: "02:26:33", kind: "warn", text: "Rate limit reached for Codex 5h window. Scheduled resume at 03:18." },
    ],
    findings: [],
    files: [{ path: "src/audio/chime.ts", added: 14, removed: 6, uncommitted: true }],
    review: {
      summary: "Adjusted WebAudio gain ramp to eliminate click artifacts on short notification chimes.",
      criteria: [
        { text: "Peak amplitude stays below -1 dBFS", met: false, evidence: "Paused on Codex 5h quota" },
      ],
      blocks: [
        { kind: "criteria" },
        {
          kind: "comparison",
          screens: [
            { id: "scr-5", title: "Waveform Envelope", caption: "Attack/release ramp comparison", kind: "chart", change: "changed" },
          ],
        },
      ],
    },
  },
  createRun({
    id: "session-58",
    ...seedReport("session-58"),
    kind: "job",
    workflow: null,
    projectId: "nightdokk",
    title: "Find why the nightly backup grew",
    model: "claude-sonnet", modelVersion: "5.6", effort: "medium",
    status: { state: "completed" },
    stage: "implement",
    now: "Answered: session logs are kept uncompressed",
    branch: "nightdokk/session-58",
    stream: [
      { stage: "implement", minutesAgo: 58, at: "09:40:12", kind: "bash", text: "du -sh data/sessions", call: { id: "session-58-1", status: "done", output: "2.1G\tdata/sessions", seconds: 2 } },
      { stage: "implement", minutesAgo: 55, at: "09:43:40", kind: "done", text: "Most of the new size is `stream.jsonl` of finished sessions. They are stored uncompressed. Do you want me to write a task for compressing them?" },
    ],
    updatedMinAgo: 28_800,
    elapsedSec: 240,
    contextPercent: 14,
  }),
];
