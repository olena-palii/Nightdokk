const SOURCE = 'backend/src/nightdokk/';
const TESTS = 'backend/tests/';

const RUN_MODULES = 'orchestrator_runner|queue_gate|run_starts|runs|run_profiles|check_logs|run_remarks|repeated_looks';
const PODMAN_AND_GIT =
  'podman\\w*|git\\w*|agent_files/.*|vcs|push|egress_proxy|host|disk_space|manifests|code_repository|remote_errors|session_files|artifact_copies|project_copies|on_github';

const PLAN = [
  ['F2', 'core/(models|ports)', 'test_models|test_event_payloads|properties/test_core_models'],
  [
    'F3',
    'adapters/sqlite/(database|sessions|schema|known_database)',
    'test_sqlite_(database|sessions)|test_schema|test_migration_backup|test_known_database',
  ],
  ['F4', 'api/(errors|routes)|api_schema', 'test_health_api'],
  ['N1', 'bootstrap|server|__main__|__init__', 'test_graceful_stop|test_server(_stop)?|test_instances|test_background'],
  ['A', 'core/.*', 'properties/test_core_.*|test_state_machine|test_flags'],
  ['B', 'adapters/providers/.*', 'properties/test_adapters_providers_.*|test_providers|test_learned_reset'],
  [
    'C',
    'adapters/sqlite/(?!update_state\\.).*',
    'properties/test_adapters_sqlite_.*|test_sqlite_repositories|test_usage_totals|test_archive|test_default_backups',
  ],
  [
    'D',
    `adapters/(${PODMAN_AND_GIT})`,
    'test_podman_.*|test_agent_files|test_safe_git|test_vcs_.*|test_git_push|test_session_files|test_abandoned_networks|test_agy_web_tools|test_disk_space|test_egress_(proxy|sandbox)|test_github_.*|test_project_copies|test_process_groups|test_stream_archive|json_lines|leftovers|test_leftovers',
  ],
  [
    'R',
    `app/(${RUN_MODULES})|features/(pull_requests|request_\\w+|run_copies)/.*`,
    'test_orchestrator_runner|test_queue_holds|test_run_capacity|test_signed_out_queue|test_stage_loops|test_pull_requests|test_approvals|test_continued_work|test_run_launch|test_run_returns|test_unreadable_profiles|test_workflow_step_orders|test_comments|fake_github',
  ],
  [
    'E',
    'app/.*',
    'test_cancel.*|test_session_.*|test_turn_recovery|test_saved_(endings|log)|test_egress_policy|test_log_reader.*|test_leftover_logs|test_reconciler|test_container.*|test_limit.*|test_lost_connection|test_retention|test_branches|test_connections|test_forbidden_commits|test_keep_awake|test_node_heartbeat|test_overloads|test_sign_ins|test_stall_orders|test_start_without_podman|test_unsaved_failed_starts|session_world|turns',
  ],
  [
    'S',
    'features/(issues|analytics|settings|resource_usage|local_checks)/.*',
    '(properties/test_features|test)_(issues|analytics|settings|resource_usage|local_checks).*',
  ],
  ['P', 'api/.*', 'test_.*_api|test_event_stream_signs'],
  [
    'V',
    'features/(connected_devices|device_gate|network_site|remote_access|prototype_link)/.*',
    'properties/test_features_connected_devices_.*|test_device_gate|test_remote_access.*|test_prototype_link',
  ],
  [
    'U',
    'features/(updates|update_try|installation|doctor|doctor_database)/.*|adapters/(clock|connection|env|lan|update_command|web_build|__init__|sqlite/update_state)',
    'properties/test_features_(updates|installation)_.*|test_update.*|test_doctor',
  ],
].map(([stream, sources, tests]) => [stream, new RegExp(`^(${SOURCE}(${sources})\\.(py|sql)|${TESTS}(${tests})\\.py)$`)]);

export const NOBODY = 'nobody';

export const STREAMS = [...PLAN.map(([stream]) => stream).sort(), NOBODY];

export const streamOf = (file) => PLAN.find(([, files]) => files.test(file))?.[0] ?? NOBODY;
