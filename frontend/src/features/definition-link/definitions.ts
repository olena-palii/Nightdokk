export const agents = {
  planner: 'Break work into independently verifiable steps.',
  triage: 'Group incoming issues by impact and ownership.',
  'security-audit': 'Review changes against the project security boundaries.',
  'worktree-sync': 'Check the worktree against the target branch.',
  'local-runner': 'Run the project checks in the local workspace.',
  architect: 'Map dependencies and propose boundaries before implementation.',
  autonomous: 'Work through the plan independently and stop at approval gates.',
  coder: 'Implement the agreed change within the project conventions.',
  researcher: 'Trace the relevant code and document evidence for each finding.',
  reviewer: 'Review changed behavior and rank regressions by impact.',
  tester: 'Reproduce the reported behavior with a focused regression test.',
  verifier: 'Verify acceptance criteria and record results for each check.',
};

export const skills = {
  'design-review': 'Check contrast, focus order and palette tokens across themes.',
  'test-suite': 'Run the relevant suites and summarize reproducible failures.',
  'code-review': 'Inspect the diff for regressions and missing coverage.',
  'repo-search': 'Trace callers and identify affected files before editing.',
};
