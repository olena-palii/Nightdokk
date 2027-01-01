export interface paths {
  '/api/analytics/tags': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['tag_analytics_api_analytics_tags_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/health': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['get_health_api_health_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/inbox': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['list_inbox_api_inbox_get'];
    put?: never;
    post: operations['capture_to_inbox_api_inbox_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/inbox/{item_id}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations['dismiss_inbox_item_api_inbox__item_id__delete'];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/issues/{issue_id}/decision': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations['set_decision_api_issues__issue_id__decision_put'];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/limits': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['list_limits_api_limits_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/nodes': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['list_nodes_api_nodes_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/projects': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['list_projects_api_projects_get'];
    put?: never;
    post: operations['create_project_api_projects_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/projects/{project_id}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['get_project_api_projects__project_id__get'];
    put?: never;
    post?: never;
    delete: operations['delete_project_api_projects__project_id__delete'];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/projects/{project_id}/worktrees': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['list_worktrees_api_projects__project_id__worktrees_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/queue': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['get_queue_api_queue_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/remote-access': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['remote_access_api_remote_access_get'];
    put: operations['change_remote_access_api_remote_access_put'];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/remote-access/devices': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations['remove_all_devices_api_remote_access_devices_delete'];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/remote-access/devices/current': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations['disconnect_this_device_api_remote_access_devices_current_delete'];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/remote-access/links': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations['connect_device_api_remote_access_links_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/runs': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['list_runs_api_runs_get'];
    put?: never;
    post: operations['start_run_api_runs_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/runs/{run_id}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['get_run_api_runs__run_id__get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/runs/{run_id}/approve': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations['approve_run_api_runs__run_id__approve_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/runs/{run_id}/cancel': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations['cancel_run_api_runs__run_id__cancel_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/runs/{run_id}/checks/again': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations['check_again_api_runs__run_id__checks_again_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/runs/{run_id}/checks/skip': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations['continue_without_checks_api_runs__run_id__checks_skip_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/runs/{run_id}/conflict/fix': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations['fix_conflict_api_runs__run_id__conflict_fix_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/runs/{run_id}/issues': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['list_issues_api_runs__run_id__issues_get'];
    put?: never;
    post: operations['add_issue_api_runs__run_id__issues_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/runs/{run_id}/merge': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations['approve_and_merge_api_runs__run_id__merge_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/runs/{run_id}/resources': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['run_resources_api_runs__run_id__resources_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/sessions': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['list_sessions_api_sessions_get'];
    put?: never;
    post: operations['create_session_api_sessions_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/sessions/{session_id}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['get_session_api_sessions__session_id__get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/sessions/{session_id}/archive': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['preview_archive_api_sessions__session_id__archive_get'];
    put?: never;
    post: operations['archive_api_sessions__session_id__archive_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/sessions/{session_id}/artifacts': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['list_artifacts_api_sessions__session_id__artifacts_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/sessions/{session_id}/artifacts/{artifact_id}/content': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['artifact_content_api_sessions__session_id__artifacts__artifact_id__content_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/sessions/{session_id}/cancel': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations['cancel_api_sessions__session_id__cancel_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/sessions/{session_id}/events/stream': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['stream_api_sessions__session_id__events_stream_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/sessions/{session_id}/files': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['files_api_sessions__session_id__files_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/sessions/{session_id}/reply': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations['reply_api_sessions__session_id__reply_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/sessions/{session_id}/stop/acknowledge': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations['acknowledge_stop_api_sessions__session_id__stop_acknowledge_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/sessions/{session_id}/usage': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['get_usage_api_sessions__session_id__usage_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/settings/backup': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['backup_settings_api_settings_backup_get'];
    put: operations['change_backup_settings_api_settings_backup_put'];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/settings/theme': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['theme_settings_api_settings_theme_get'];
    put: operations['change_theme_settings_api_settings_theme_put'];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/sign-ins': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['list_sign_ins_api_sign_ins_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/sign-ins/{provider}/try-again': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations['try_again_api_sign_ins__provider__try_again_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/updates': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['update_status_api_updates_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/updates/check': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations['check_for_updates_api_updates_check_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/updates/installation': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations['installation_status_api_updates_installation_get'];
    put?: never;
    post: operations['install_newest_version_api_updates_installation_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
}
export type webhooks = Record<string, never>;
export interface components {
  schemas: {
    AboutCommit: {
      commit: string;
    };
    AcknowledgeStop: {
      number: number;
    };
    ApproveRun: {
      session_id: string;
    };
    ArchivePreview: {
      stops_agent: boolean;
      uncommitted_changes: boolean | null;
    };
    Artifact: {
      created_at: string;
      direction: 'agent_output' | 'user_input';
      id: string;
      mime_type: string;
      relative_path: string;
      session_id: string;
      size_bytes: number;
    };
    BackupSettings: {
      auto_backup: boolean;
    };
    BackupState: {
      auto_backup: boolean;
      failure: string | null;
    };
    BlockedHost: {
      count: number;
      host: string;
    };
    Body_reply_api_sessions__session_id__reply_post: {
      files?: string[] | null;
      question: number;
      text: string;
    };
    BranchFetchDone: {
      at: string;
      head: string | null;
      kind: 'fetched' | 'no_workspace' | 'up_to_date';
    };
    BranchFetchFailed: {
      at: string;
      error: string;
      kind: 'failed';
    };
    BranchFetchFailedReason: {
      error: string;
      kind: 'branch_fetch_failed';
      step_id: string;
    };
    BranchFetchRefused: {
      at: string;
      kind: 'forbidden_mention';
      report: string;
    };
    CancellingReason: {
      kind: 'cancelling';
    };
    ConnectedDevice: {
      connected_at: string;
      id: string;
      last_seen_at: string;
      name: string;
      this_device: boolean;
    };
    ContainerCeiling: {
      cpus: number;
      memory_bytes: number;
    };
    ContainerLoad: {
      cpu: number | null;
      memory_bytes: number | null;
    };
    CreateProjectRequest: {
      default_branch?: string;
      name: string;
      repo_path: string;
      theme?: components['schemas']['ProjectTheme-Input'];
      worktrees_root?: string | null;
    };
    CreateSessionRequest: {
      agent: string;
      mode?: 'autonomous';
      needs_graphics?: boolean;
      node_id?: string | null;
      project_id: string;
      prompt: string;
      provider: 'claude' | 'codex' | 'antigravity';
      source_ref?: string | null;
      tags?: string[];
      title: string;
    };
    'Decision-Input': {
      kind: 'fix_now' | 'out_of_plan' | 'not_a_problem' | 'duplicate' | 'deferred' | 'needs_you';
      reason: string;
      useful?: boolean | null;
    };
    'Decision-Output': {
      kind: 'fix_now' | 'out_of_plan' | 'not_a_problem' | 'duplicate' | 'deferred' | 'needs_you';
      reason: string;
      useful: boolean | null;
    };
    DeviceLink: {
      device_id: string;
      expires_at: string;
      url: string;
    };
    DomainEvent: {
      created_at: string;
      id: number;
      kind: 'state_changed' | 'tool_call' | 'input_requested' | 'user_reply' | 'warning' | 'network_blocked';
      payload_json: string;
      session_id: string;
    };
    EventPayloads: {
      input_requested: components['schemas']['InputRequestedPayload'] | components['schemas']['TruncatedPayload'];
      network_blocked: components['schemas']['NetworkBlockedPayload'] | components['schemas']['TruncatedPayload'];
      state_changed: components['schemas']['StateChangedPayload'] | components['schemas']['TruncatedPayload'];
      tool_call: components['schemas']['ToolCallPayload'] | components['schemas']['TruncatedPayload'];
      user_reply: components['schemas']['UserReplyPayload'] | components['schemas']['TruncatedPayload'];
      warning: components['schemas']['WarningPayload'] | components['schemas']['TruncatedPayload'];
    };
    HTTPValidationError: {
      detail?: components['schemas']['ValidationError'][];
    };
    HealthResponse: {
      flags: {
        [key: string]: boolean;
      };
      status: string;
      version: string;
    };
    InboxItem: {
      created_at: string;
      id: string;
      text: string;
    };
    InputRequestedPayload: {
      prompt: string;
    };
    Installation: {
      blocked: string | null;
      image_command: string | null;
      last_update: components['schemas']['LastUpdate'] | null;
      never_updated: boolean;
      phase: 'none' | 'preparing' | 'switching' | 'stuck' | 'done' | 'already_running' | 'failed';
      problem: string | null;
      run: string | null;
      running_commit: string | null;
      short_commit: string | null;
      start_again: boolean;
      step: string | null;
    };
    Issue: {
      created_at: string;
      decision: components['schemas']['Decision-Output'] | null;
      details: string;
      found_by: string | null;
      id: string;
      priority: 'P0' | 'P1' | 'P2' | 'P3' | 'P4';
      process_cause: string | null;
      run_id: string;
      source: 'user' | 'review' | 'check' | 'coordinator';
      tags: string[];
      title: string;
    };
    Judgement: {
      checks: string[];
      conflict: boolean;
      passed: number;
      total: number;
      verdict: components['schemas']['Verdict'];
    };
    LastUpdate: {
      commits: components['schemas']['MissingCommit'][];
      count: number;
      finished_at: string | null;
    };
    LaunchFailedReason: {
      error: string;
      kind: 'launch_failed';
      step_id: string;
    };
    LimitWindow: {
      account_id: string;
      provider: string;
      remaining_pct: number | null;
      resets_at: string | null;
      source: 'provider_telemetry' | 'rate_limit_signal';
      updated_at: string;
      window_kind: '5h' | '7d';
    };
    LocalTransport: {
      kind: 'local';
    };
    MissingCommit: {
      commit: string;
      short_commit: string;
      title: string;
    };
    ModelUsage: {
      cache_read_tokens: number;
      cache_write_tokens: number;
      input_tokens: number;
      model: string | null;
      output_tokens: number;
    };
    NetworkBlockedPayload: {
      hosts: components['schemas']['BlockedHost'][];
      more_hosts: number;
    };
    NewInboxItem: {
      text: string;
    };
    NewIssue: {
      details?: string;
      priority: 'P0' | 'P1' | 'P2' | 'P3' | 'P4';
      process_cause?: string | null;
      tags?: string[];
      title: string;
    };
    NoConnectionReason: {
      kind: 'no_connection';
    };
    Node: {
      capabilities: ('cpu' | 'xvfb' | 'gpu')[];
      created_at: string;
      id: string;
      last_heartbeat_at: string | null;
      name: string;
      status: 'online' | 'offline' | 'degraded';
      transport: components['schemas']['LocalTransport'] | components['schemas']['RemoteAgentTransport'];
    };
    NodeUnavailableReason: {
      kind: 'node_unavailable';
    };
    OpenApproval: {
      session_id: string;
    };
    OpenQuestion: {
      id: number;
      prompt: string;
      session_id: string;
    };
    OrchestratorLink: {
      run_id: string;
      step_id: string;
    };
    PausedLimitInfo: {
      resume_at: string;
    };
    ProfileUnreadableReason: {
      error: string;
      kind: 'profile_unreadable';
    };
    ProjectResponse: {
      created_at: string;
      default_branch: string;
      id: string;
      name: string;
      repo_path: string;
      theme: components['schemas']['ProjectTheme-Output'];
      worktrees_root: string | null;
    };
    'ProjectTheme-Input': {
      accent_color?: string | null;
      background_style?: ('solid' | 'tint' | 'gradient') | null;
      badge_icon?: string | null;
    };
    'ProjectTheme-Output': {
      accent_color: string | null;
      background_style: ('solid' | 'tint' | 'gradient') | null;
      badge_icon: string | null;
    };
    ProviderSignIn: {
      may_try: boolean;
      provider: string;
      works: boolean | null;
    };
    PullRequestState: 'open' | 'closed' | 'merged';
    QueueHold: {
      kind: 'disk_full' | 'disk_unchecked' | 'image_missing' | 'image_unchecked' | 'usage_limit' | 'signed_out' | 'github';
      message: string;
      provider: string | null;
      until: string | null;
    };
    Recovery: {
      continued: boolean;
      conversation_lost: boolean;
      failed_resumes: number;
      limit_reset: string | null;
      lost_connections: number;
      next_limit_try: string | null;
      outside_stops: number;
      problem: components['schemas']['ResumeProblem'] | null;
      retries: number;
    };
    RemoteAccess: {
      available: boolean;
      devices: components['schemas']['ConnectedDevice'][];
      enabled: boolean;
      on_this_computer: boolean;
      problem: string | null;
      unused_link: string | null;
    };
    RemoteAccessChange: {
      enabled: boolean;
    };
    RemoteAgentTransport: {
      endpoint: string;
      kind: 'remote_agent';
    };
    RemoteProblem: 'unreachable' | 'signed_out' | 'no_right' | 'refused' | 'branch_moved' | 'no_github' | 'local_git' | 'elsewhere';
    RequestMerge: {
      message: string | null;
      state: 'wanted' | 'sending' | 'refused' | 'merged';
    };
    RequestQuestion:
      'broken' | 'no_checks' | 'silent' | 'other_head' | 'signed_out' | 'no_right' | 'refused' | 'branch_moved' | 'no_github' | 'elsewhere';
    ResumeProblem: {
      error: string;
      kind: 'node_unavailable' | 'no_connection' | 'signed_out' | 'retrying';
    };
    RetriesExhaustedReason: {
      kind: 'retries_exhausted';
      step_id: string;
    };
    RetryingReason: {
      error: string;
      kind: 'retrying';
      resume_at: string;
    };
    RoundsExhaustedReason: {
      cause: 'checks' | 'forbidden_mention' | 'conflict' | 'comments';
      kind: 'rounds_exhausted';
      rounds: number;
      step_id: string;
    };
    RunPullRequest: {
      commit: string | null;
      judgement: components['schemas']['Judgement'] | null;
      merge: components['schemas']['RequestMerge'] | null;
      message: string | null;
      number: number | null;
      problem: components['schemas']['RemoteProblem'] | null;
      question: components['schemas']['RequestQuestion'] | null;
      read_at: string | null;
      state: components['schemas']['PullRequestState'] | null;
      url: string | null;
    };
    RunQueue: {
      holds: components['schemas']['QueueHold'][];
    };
    RunResources: {
      ceiling: components['schemas']['ContainerCeiling'] | null;
      sessions: components['schemas']['SessionLoad'][];
    };
    RunStage: 'work' | 'checks' | 'agent_review' | 'review';
    Session: {
      agent: string;
      archived_at: string | null;
      archiving: boolean;
      branch_fetch:
        | (
            | components['schemas']['BranchFetchDone']
            | components['schemas']['BranchFetchFailed']
            | components['schemas']['BranchFetchRefused']
          )
        | null;
      branch_name: string;
      cancelling: boolean;
      container_id: string | null;
      created_at: string;
      ending: boolean;
      error_message: string | null;
      finished_at: string | null;
      id: string;
      last_activity_at: string | null;
      mode: string;
      needs_graphics: boolean;
      node_id: string;
      open_tool_calls: number;
      orchestrator: components['schemas']['OrchestratorLink'] | null;
      paused_limit: components['schemas']['PausedLimitInfo'] | null;
      pinned: boolean;
      pr_url: string | null;
      project_id: string;
      provider: string;
      provider_session_id: string | null;
      question_id: number | null;
      recovery: components['schemas']['Recovery'];
      snapshot_id: string;
      source_ref: string;
      started_at: string | null;
      state: components['schemas']['SessionState'];
      stop: components['schemas']['SessionStop'] | null;
      stop_count: number;
      stream_line_offset: number;
      title: string;
      updated_at: string;
    };
    SessionFailedReason: {
      error: string | null;
      kind: 'session_failed';
    };
    SessionFiles: {
      path: string | null;
    };
    SessionLoad: {
      current: components['schemas']['ContainerLoad'] | null;
      peak: components['schemas']['ContainerLoad'];
      session_id: string;
    };
    SessionRun: {
      agent: string;
      archived_at: string | null;
      archiving: boolean;
      created_at: string;
      finished_at: string | null;
      id: string;
      kind: 'session';
      node_id: string;
      project_id: string;
      provider: string;
      question: components['schemas']['OpenQuestion'] | null;
      reason:
        | (
            | components['schemas']['SessionFailedReason']
            | components['schemas']['CancellingReason']
            | components['schemas']['UsageLimitReason']
            | components['schemas']['NodeUnavailableReason']
            | components['schemas']['NoConnectionReason']
            | components['schemas']['SignedOutReason']
            | components['schemas']['RetryingReason']
          )
        | null;
      session_ids: string[];
      started_at: string | null;
      state: components['schemas']['SessionState'];
      tags: string[];
      title: string;
      updated_at: string;
      usage: components['schemas']['TokenCounts'];
    };
    SessionState:
      'queued' | 'provisioning' | 'running' | 'waiting_input' | 'paused_limit' | 'paused_user' | 'completed' | 'failed' | 'cancelled';
    SessionStop: {
      acknowledged: boolean;
      kind: components['schemas']['StopKind'];
      number: number;
    };
    SessionUsage: {
      by_model: components['schemas']['ModelUsage'][];
      totals: components['schemas']['TokenCounts'];
    };
    SignedOutReason: {
      kind: 'signed_out';
      provider: string;
    };
    StartRun: {
      key?: string | null;
      tags?: string[];
      task: string;
    };
    StateChangedPayload: {
      state: components['schemas']['SessionState'];
    };
    StepEffort: {
      models: string[];
      session_id: string;
      usage: components['schemas']['TokenCounts'];
    };
    StepFailedReason: {
      kind: 'step_failed';
      step_id: string;
    };
    StopKind: 'sign_in' | 'time_limit' | 'cost_limit' | 'stalled';
    TagAnalytics: {
      completion_rate: number | null;
      median_duration_seconds: number | null;
      median_input_tokens: number | null;
      median_output_tokens: number | null;
      session_count: number;
      snapshot_ids: string[];
      tag: string;
      total_input_tokens: number;
      total_output_tokens: number;
    };
    ThemeSettings: {
      default_theme: string | null;
    };
    TokenCounts: {
      cache_read_tokens: number;
      cache_write_tokens: number;
      input_tokens: number;
      output_tokens: number;
    };
    ToolCallPayload: {
      name: string;
    };
    TruncatedPayload: {
      truncated: true;
    };
    UpdateStatus: {
      ahead: number;
      behind: number;
      brings: ('page' | 'code' | 'migration' | 'packages' | 'image' | 'start_scripts')[];
      checked_at: string | null;
      commit: string | null;
      has_local_changes: boolean;
      keeps_running: boolean;
      missing: components['schemas']['MissingCommit'][];
      short_commit: string | null;
      state: 'checking' | 'up_to_date' | 'behind' | 'diverged' | 'local_changes' | 'no_remote' | 'check_failed' | 'unknown_version';
    };
    UsageLimitReason: {
      kind: 'usage_limit';
      resume_at: string;
    };
    UserReplyPayload: {
      files: string[];
      text: string;
    };
    ValidationError: {
      ctx?: Record<string, never>;
      input?: unknown;
      loc: (string | number)[];
      msg: string;
      type: string;
    };
    Verdict: 'closed' | 'merged' | 'other_head' | 'conflict' | 'failed' | 'broken' | 'no_checks' | 'silent' | 'waiting' | 'passed';
    WarningPayload: {
      provider: string;
      shape: string;
      stream_offset: number;
    };
    WorkflowRun: {
      approval: components['schemas']['OpenApproval'] | null;
      created_at: string;
      current_step_id: string | null;
      finished_at: string | null;
      id: string;
      kind: 'workflow';
      node_id: string;
      project_id: string;
      pull_request: components['schemas']['RunPullRequest'] | null;
      question: components['schemas']['OpenQuestion'] | null;
      reason:
        | (
            | components['schemas']['LaunchFailedReason']
            | components['schemas']['StepFailedReason']
            | components['schemas']['BranchFetchFailedReason']
            | components['schemas']['RetriesExhaustedReason']
            | components['schemas']['RoundsExhaustedReason']
            | components['schemas']['ProfileUnreadableReason']
            | components['schemas']['CancellingReason']
            | components['schemas']['UsageLimitReason']
            | components['schemas']['NodeUnavailableReason']
            | components['schemas']['NoConnectionReason']
            | components['schemas']['SignedOutReason']
            | components['schemas']['RetryingReason']
          )
        | null;
      session_ids: string[];
      skipped_stages: components['schemas']['RunStage'][];
      stage: components['schemas']['RunStage'];
      started_at: string | null;
      state: components['schemas']['SessionState'];
      steps: components['schemas']['StepEffort'][];
      tags: string[];
      title: string;
      updated_at: string;
      usage: components['schemas']['TokenCounts'];
    };
    WorktreeResponse: {
      branch: string | null;
      head_sha: string;
      is_dirty: boolean;
      path: string;
    };
  };
  responses: never;
  parameters: never;
  requestBodies: never;
  headers: never;
  pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
  tag_analytics_api_analytics_tags_get: {
    parameters: {
      query?: {
        tags?: string | null;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': string[] | components['schemas']['TagAnalytics'][];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  get_health_api_health_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HealthResponse'];
        };
      };
    };
  };
  list_inbox_api_inbox_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['InboxItem'][];
        };
      };
    };
  };
  capture_to_inbox_api_inbox_post: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['NewInboxItem'];
      };
    };
    responses: {
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['InboxItem'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  dismiss_inbox_item_api_inbox__item_id__delete: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        item_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['InboxItem'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  set_decision_api_issues__issue_id__decision_put: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        issue_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['Decision-Input'];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['Issue'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  list_limits_api_limits_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['LimitWindow'][];
        };
      };
    };
  };
  list_nodes_api_nodes_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['Node'][];
        };
      };
    };
  };
  list_projects_api_projects_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['ProjectResponse'][];
        };
      };
    };
  };
  create_project_api_projects_post: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['CreateProjectRequest'];
      };
    };
    responses: {
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['ProjectResponse'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  get_project_api_projects__project_id__get: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        project_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['ProjectResponse'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  delete_project_api_projects__project_id__delete: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        project_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  list_worktrees_api_projects__project_id__worktrees_get: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        project_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['WorktreeResponse'][];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  get_queue_api_queue_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['RunQueue'];
        };
      };
    };
  };
  remote_access_api_remote_access_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['RemoteAccess'];
        };
      };
    };
  };
  change_remote_access_api_remote_access_put: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['RemoteAccessChange'];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['RemoteAccess'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  remove_all_devices_api_remote_access_devices_delete: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['RemoteAccess'];
        };
      };
    };
  };
  disconnect_this_device_api_remote_access_devices_current_delete: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['RemoteAccess'];
        };
      };
    };
  };
  connect_device_api_remote_access_links_post: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['DeviceLink'];
        };
      };
    };
  };
  list_runs_api_runs_get: {
    parameters: {
      query?: {
        project_id?: string | null;
        before?: string | null;
        kind?: ('session' | 'workflow') | null;
        limit?: number;
        asking?: boolean;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': (components['schemas']['SessionRun'] | components['schemas']['WorkflowRun'])[];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  start_run_api_runs_post: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['StartRun'];
      };
    };
    responses: {
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['SessionRun'] | components['schemas']['WorkflowRun'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  get_run_api_runs__run_id__get: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        run_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['SessionRun'] | components['schemas']['WorkflowRun'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  approve_run_api_runs__run_id__approve_post: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        run_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['ApproveRun'];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['SessionRun'] | components['schemas']['WorkflowRun'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  cancel_run_api_runs__run_id__cancel_post: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        run_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['SessionRun'] | components['schemas']['WorkflowRun'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  check_again_api_runs__run_id__checks_again_post: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        run_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['AboutCommit'];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['AboutCommit'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  continue_without_checks_api_runs__run_id__checks_skip_post: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        run_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['AboutCommit'];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['AboutCommit'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  fix_conflict_api_runs__run_id__conflict_fix_post: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        run_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['AboutCommit'];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['AboutCommit'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  list_issues_api_runs__run_id__issues_get: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        run_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['Issue'][];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  add_issue_api_runs__run_id__issues_post: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        run_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['NewIssue'];
      };
    };
    responses: {
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['Issue'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  approve_and_merge_api_runs__run_id__merge_post: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        run_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['AboutCommit'];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['AboutCommit'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  run_resources_api_runs__run_id__resources_get: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        run_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['RunResources'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  list_sessions_api_sessions_get: {
    parameters: {
      query?: {
        project_id?: string | null;
        state?: components['schemas']['SessionState'] | null;
        tag?: string | null;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['Session'][];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  create_session_api_sessions_post: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['CreateSessionRequest'];
      };
    };
    responses: {
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['Session'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  get_session_api_sessions__session_id__get: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        session_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['Session'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  preview_archive_api_sessions__session_id__archive_get: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        session_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['ArchivePreview'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  archive_api_sessions__session_id__archive_post: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        session_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['Session'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  list_artifacts_api_sessions__session_id__artifacts_get: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        session_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['Artifact'][];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  artifact_content_api_sessions__session_id__artifacts__artifact_id__content_get: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        session_id: string;
        artifact_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': unknown;
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  cancel_api_sessions__session_id__cancel_post: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        session_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['Session'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  stream_api_sessions__session_id__events_stream_get: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        session_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'text/event-stream': components['schemas']['DomainEvent'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  files_api_sessions__session_id__files_get: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        session_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['SessionFiles'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  reply_api_sessions__session_id__reply_post: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        session_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'multipart/form-data': components['schemas']['Body_reply_api_sessions__session_id__reply_post'];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['Session'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  acknowledge_stop_api_sessions__session_id__stop_acknowledge_post: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        session_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['AcknowledgeStop'];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['Session'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  get_usage_api_sessions__session_id__usage_get: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        session_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['SessionUsage'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  backup_settings_api_settings_backup_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['BackupState'];
        };
      };
    };
  };
  change_backup_settings_api_settings_backup_put: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['BackupSettings'];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['BackupState'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  theme_settings_api_settings_theme_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['ThemeSettings'];
        };
      };
    };
  };
  change_theme_settings_api_settings_theme_put: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['ThemeSettings'];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['ThemeSettings'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  list_sign_ins_api_sign_ins_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['ProviderSignIn'][];
        };
      };
    };
  };
  try_again_api_sign_ins__provider__try_again_post: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        provider: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['ProviderSignIn'];
        };
      };
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  update_status_api_updates_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['UpdateStatus'];
        };
      };
    };
  };
  check_for_updates_api_updates_check_post: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['UpdateStatus'];
        };
      };
    };
  };
  installation_status_api_updates_installation_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['Installation'];
        };
      };
    };
  };
  install_newest_version_api_updates_installation_post: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      202: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['Installation'];
        };
      };
    };
  };
}
