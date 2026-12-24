-- Execution Nodes (local and future remote nodes)
CREATE TABLE nodes (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    transport TEXT NOT NULL CHECK (transport IN ('local', 'remote_agent')),
    endpoint TEXT,
    capabilities_json TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('online', 'offline', 'degraded')),
    last_heartbeat_at TEXT,
    created_at TEXT NOT NULL
);

-- Managed Projects (with per-project UI theme and git discovery paths)
CREATE TABLE projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    repo_path TEXT NOT NULL,
    worktrees_root TEXT,
    default_branch TEXT NOT NULL DEFAULT 'main',
    theme_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);

-- Immutable configuration snapshot per session / orchestrator run
CREATE TABLE config_snapshots (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('session', 'orchestrator')),
    sha256 TEXT NOT NULL UNIQUE,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);

-- Multi-step Orchestrator Runs
CREATE TABLE orchestrator_runs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id),
    node_id TEXT NOT NULL REFERENCES nodes(id),
    snapshot_id TEXT NOT NULL REFERENCES config_snapshots(id),
    name TEXT NOT NULL,
    current_step_id TEXT,
    state TEXT NOT NULL CHECK (state IN (
        'queued', 'running', 'waiting_input', 'paused_limit',
        'completed', 'failed', 'cancelled'
    )),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- Agent Sessions
CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    node_id TEXT NOT NULL REFERENCES nodes(id),
    project_id TEXT NOT NULL REFERENCES projects(id),
    snapshot_id TEXT NOT NULL REFERENCES config_snapshots(id),
    orchestrator_run_id TEXT REFERENCES orchestrator_runs(id),
    orchestrator_step_id TEXT,
    title TEXT NOT NULL,
    provider TEXT NOT NULL,
    agent TEXT NOT NULL,
    mode TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN (
        'queued', 'provisioning', 'running', 'waiting_input',
        'paused_limit', 'paused_user', 'completed', 'failed', 'cancelled'
    )),
    provider_session_id TEXT,
    container_id TEXT,
    source_ref TEXT NOT NULL,
    branch_name TEXT NOT NULL,
    pr_url TEXT,
    resume_at TEXT,
    error_message TEXT,
    started_at TEXT,
    finished_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- Session Tags (for hypothesis testing & before/after comparisons)
CREATE TABLE session_tags (
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    tag TEXT NOT NULL,
    PRIMARY KEY (session_id, tag)
);

-- Structured Domain Events (NOT raw stdout lines)
CREATE TABLE events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);

-- Token Usage & Cost Tracking
CREATE TABLE token_usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    account_id TEXT NOT NULL DEFAULT 'default',
    model TEXT NOT NULL,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    cache_read_tokens INTEGER NOT NULL DEFAULT 0,
    cache_write_tokens INTEGER NOT NULL DEFAULT 0,
    recorded_at TEXT NOT NULL
);

-- 5h / 7d Provider Quota Telemetry & Reset Signals (primary source for UI status line)
CREATE TABLE limit_windows (
    provider TEXT NOT NULL,
    account_id TEXT NOT NULL DEFAULT 'default',
    window_kind TEXT NOT NULL CHECK (window_kind IN ('5h', '7d')),
    remaining_pct REAL,
    resets_at TEXT,
    source TEXT NOT NULL CHECK (source IN ('provider_telemetry', 'rate_limit_signal')),
    updated_at TEXT NOT NULL,
    PRIMARY KEY (provider, account_id, window_kind)
);

-- Artifacts (screenshots, files, visual reports, user uploads)
CREATE TABLE artifacts (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    direction TEXT NOT NULL CHECK (direction IN ('agent_output', 'user_input')),
    relative_path TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    created_at TEXT NOT NULL
);
