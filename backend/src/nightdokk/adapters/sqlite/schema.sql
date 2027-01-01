CREATE TABLE agent_starts (
    session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
    number INTEGER NOT NULL CHECK (number > 0),
    has_worked INTEGER NOT NULL DEFAULT 0 CHECK (has_worked IN (0, 1))
) WITHOUT ROWID;

CREATE TABLE artifacts (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    direction TEXT NOT NULL CHECK (direction IN ('agent_output', 'user_input')),
    relative_path TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    created_at TEXT NOT NULL
);

CREATE INDEX artifacts_by_session ON artifacts (session_id);

CREATE TABLE config_snapshots (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('session', 'orchestrator')),
    sha256 TEXT NOT NULL UNIQUE,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE connected_devices (
    token_digest BLOB PRIMARY KEY CHECK (length(token_digest) = 32),
    id TEXT NOT NULL UNIQUE,
    access_id INTEGER NOT NULL DEFAULT 1 REFERENCES remote_access(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    connected_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
);

CREATE TABLE events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE INDEX events_by_session ON events (session_id);

CREATE TABLE inbox_items (
    id TEXT PRIMARY KEY,
    text TEXT NOT NULL CHECK (text <> ''),
    created_at TEXT NOT NULL,
    dismissed_at TEXT
);

CREATE INDEX inbox_items_shown ON inbox_items (created_at) WHERE dismissed_at IS NULL;

CREATE TABLE issue_tags (
    issue_id TEXT NOT NULL REFERENCES issues(id),
    tag TEXT NOT NULL,
    PRIMARY KEY (issue_id, tag)
);

CREATE TABLE issues (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES orchestrator_runs(id),
    source TEXT NOT NULL CHECK (source IN ('user', 'review', 'check', 'coordinator')),
    found_by TEXT,
    title TEXT NOT NULL,
    details TEXT NOT NULL,
    priority TEXT NOT NULL CHECK (priority IN ('P0', 'P1', 'P2', 'P3', 'P4')),
    decision TEXT CHECK (decision IN ('fix_now', 'out_of_plan', 'not_a_problem', 'duplicate', 'deferred', 'needs_you')),
    decision_reason TEXT,
    useful INTEGER CHECK (useful IN (0, 1)),
    process_cause TEXT,
    created_at TEXT NOT NULL,
    CHECK ((decision IS NULL) = (decision_reason IS NULL)),
    CHECK (useful IS NULL OR decision IS NOT NULL)
);

CREATE INDEX issues_by_run ON issues (run_id, created_at);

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

CREATE TABLE network_reports (
    container_id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE
);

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

CREATE TABLE orchestrator_runs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id),
    node_id TEXT NOT NULL REFERENCES nodes(id),
    snapshot_id TEXT NOT NULL REFERENCES config_snapshots(id),
    name TEXT NOT NULL,
    current_step_id TEXT,
    state TEXT NOT NULL CHECK (state IN ('queued', 'running', 'waiting_input', 'paused_limit', 'completed', 'failed', 'cancelled')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    failure_json TEXT,
    source_ref TEXT
);

CREATE TABLE projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    repo_path TEXT NOT NULL,
    worktrees_root TEXT,
    default_branch TEXT NOT NULL DEFAULT 'main',
    theme_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);

CREATE TABLE provider_sign_ins (
    provider TEXT PRIMARY KEY,
    counter INTEGER NOT NULL DEFAULT 0 CHECK (counter >= 0),
    shown_by INTEGER NOT NULL DEFAULT 0 CHECK (shown_by BETWEEN 0 AND counter),
    works INTEGER CHECK (works IN (0, 1)),
    signed_in_at INTEGER NOT NULL DEFAULT 0 CHECK (signed_in_at BETWEEN 0 AND counter),
    seen_mark TEXT,
    try_session_id TEXT,
    fewer INTEGER NOT NULL DEFAULT 0 CHECK (fewer >= 0),
    lowered_at INTEGER NOT NULL DEFAULT 0 CHECK (lowered_at >= 0),
    worked INTEGER NOT NULL DEFAULT 0 CHECK (worked >= 0),
    overloaded_at TEXT
) WITHOUT ROWID;

CREATE TABLE remote_access (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    address TEXT NOT NULL,
    port INTEGER NOT NULL
);

CREATE TABLE run_approvals (
    run_id TEXT PRIMARY KEY REFERENCES orchestrator_runs(id),
    commit_sha TEXT NOT NULL,
    approved_by TEXT NOT NULL CHECK (approved_by = 'owner'),
    approved_at TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('wanted', 'sending', 'refused', 'merged')),
    message TEXT,
    merged_commit TEXT
);

CREATE TABLE run_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL REFERENCES orchestrator_runs(id) ON DELETE CASCADE,
    comment_id TEXT NOT NULL,
    thread_id TEXT,
    url TEXT NOT NULL,
    place TEXT,
    text TEXT NOT NULL,
    settled INTEGER NOT NULL CHECK (settled IN (0, 1)),
    state TEXT NOT NULL CHECK (state IN ('open', 'told', 'sent', 'answered')),
    UNIQUE (run_id, comment_id)
);

CREATE TABLE run_commits (
    run_id TEXT NOT NULL REFERENCES orchestrator_runs(id),
    commit_sha TEXT NOT NULL CHECK (length(commit_sha) = 40 AND commit_sha NOT GLOB '*[^0-9a-f]*'),
    handed_over INTEGER NOT NULL DEFAULT 0 CHECK (handed_over IN (0, 1)),
    checks_passed INTEGER CHECK (checks_passed IN (0, 1)),
    reviewed INTEGER NOT NULL DEFAULT 0 CHECK (reviewed IN (0, 1)),
    unchecked INTEGER NOT NULL DEFAULT 0 CHECK (unchecked IN (0, 1)),
    PRIMARY KEY (run_id, commit_sha)
);

CREATE TABLE run_copies (
    run_id TEXT PRIMARY KEY REFERENCES orchestrator_runs(id) ON DELETE CASCADE,
    fetched_at TEXT NOT NULL
);

CREATE TABLE run_heads (
    run_id TEXT PRIMARY KEY REFERENCES orchestrator_runs(id),
    commit_sha TEXT NOT NULL,
    FOREIGN KEY (run_id, commit_sha) REFERENCES run_commits (run_id, commit_sha)
);

CREATE TABLE run_pull_requests (
    run_id TEXT PRIMARY KEY REFERENCES orchestrator_runs(id),
    wanted_commit TEXT NOT NULL CHECK (length(wanted_commit) = 40 AND wanted_commit NOT GLOB '*[^0-9a-f]*'),
    published_commit TEXT,
    number INTEGER,
    url TEXT,
    state TEXT CHECK (state IN ('open', 'closed', 'merged', 'none')),
    problem TEXT,
    problem_message TEXT,
    waiting_since TEXT,
    judgement_json TEXT,
    read_at TEXT,
    recheck TEXT CHECK (recheck IN ('wanted', 'reopening')),
    rerun_commit TEXT,
    conflict_fix TEXT CHECK (conflict_fix IN ('wanted', 'ready')),
    CHECK ((number IS NULL) = (url IS NULL)),
    CHECK ((problem IS NULL) = (problem_message IS NULL))
);

CREATE TABLE run_returns (
    run_id TEXT NOT NULL REFERENCES orchestrator_runs(id),
    number INTEGER NOT NULL CHECK (number >= 1),
    source TEXT NOT NULL CHECK (source <> ''),
    commit_sha TEXT,
    report TEXT,
    session_id TEXT NOT NULL REFERENCES sessions(id),
    created_at TEXT NOT NULL,
    new_agent INTEGER NOT NULL DEFAULT 1 CHECK (new_agent IN (0, 1)),
    PRIMARY KEY (run_id, number)
);

CREATE TABLE run_tags (
    run_id TEXT NOT NULL,
    tag TEXT NOT NULL,
    PRIMARY KEY (run_id, tag)
);

CREATE TABLE schema_migrations (
    name TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL
);

CREATE TABLE "session_actions" (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('cancel', 'archive', 'end', 'failure', 'pause')),
    state TEXT NOT NULL CHECK (state IN ('waiting', 'carried_out', 'replaced')),
    container_id TEXT,
    ending_json TEXT CHECK (ending_json IS NULL OR json_valid(ending_json)),
    created_at TEXT NOT NULL,
    ended_at TEXT,
    CHECK ((state = 'waiting') = (ended_at IS NULL)),
    CHECK ((kind IN ('cancel', 'archive')) = (ending_json IS NULL)),
    CHECK ((kind IN ('cancel', 'archive')) = (container_id IS NULL))
);

CREATE UNIQUE INDEX one_waiting_action_per_session ON session_actions (session_id) WHERE state = 'waiting';

CREATE TABLE session_resource_usage (
    session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
    cpu_peak REAL,
    memory_peak_bytes INTEGER NOT NULL
);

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
    state TEXT NOT NULL CHECK (state IN ('queued', 'provisioning', 'running', 'waiting_input', 'paused_limit', 'paused_user', 'completed', 'failed', 'cancelled')),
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
    updated_at TEXT NOT NULL,
    stream_line_offset INTEGER NOT NULL DEFAULT 0 CHECK (stream_line_offset >= 0),
    needs_graphics INTEGER NOT NULL DEFAULT 0 CHECK (needs_graphics IN (0, 1)),
    pinned INTEGER NOT NULL DEFAULT 0,
    branch_fetch_json TEXT,
    stop_kind TEXT CHECK (stop_kind IN ('sign_in', 'time_limit', 'cost_limit', 'stalled')),
    stop_acknowledged INTEGER NOT NULL DEFAULT 0 CHECK (stop_acknowledged IN (0, 1)),
    stop_count INTEGER NOT NULL DEFAULT 0 CHECK (stop_count >= 0),
    last_activity_at TEXT,
    open_tool_calls INTEGER NOT NULL DEFAULT 0 CHECK (open_tool_calls >= 0),
    recovery_json TEXT NOT NULL DEFAULT '{}',
    question_id INTEGER,
    archived_at TEXT
);

CREATE INDEX sessions_by_run ON sessions (orchestrator_run_id);

CREATE INDEX sessions_by_state ON sessions (state);

CREATE TABLE settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    auto_backup INTEGER NOT NULL CHECK (auto_backup IN (0, 1)),
    default_theme TEXT,
    backup_failure TEXT
);

CREATE TABLE "token_usage" (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    account_id TEXT NOT NULL DEFAULT 'default',
    model TEXT,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    cache_read_tokens INTEGER NOT NULL DEFAULT 0,
    cache_write_tokens INTEGER NOT NULL DEFAULT 0,
    recorded_at TEXT NOT NULL
);

CREATE INDEX token_usage_by_session ON token_usage (session_id);

CREATE TABLE usage_totals (
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    conversation_id TEXT NOT NULL,
    total_of TEXT NOT NULL,
    input_tokens INTEGER NOT NULL,
    output_tokens INTEGER NOT NULL,
    cache_read_tokens INTEGER NOT NULL,
    cache_write_tokens INTEGER NOT NULL,
    PRIMARY KEY (session_id, conversation_id, total_of)
);
