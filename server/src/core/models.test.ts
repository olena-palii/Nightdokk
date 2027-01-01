import { expect, it } from 'vitest';
import type { z } from 'zod';
import { aSession, ID, idOf, NOW } from '../test/samples.ts';
import { Artifact } from './artifact.ts';
import { DomainEvent, EVENT_PAYLOADS, TruncatedPayload } from './events.ts';
import { create, read } from './model.ts';
import { ConfigSnapshot, Node, Project, RemoteAgentTransport, WorktreeInfo, WorktreeStatus } from './project.ts';
import { Judgement, RunPullRequest } from './pullRequests.ts';
import { RunReturn, WorkflowFailure } from './run.ts';
import { BranchFetch } from './session.ts';
import { QueueHold } from './starts.ts';
import { LimitWindow, TokenUsage } from './usage.ts';

const node: z.input<typeof Node> = {
  id: ID,
  name: 'local',
  transport: { kind: 'local' },
  capabilities: ['cpu'],
  status: 'online',
  created_at: NOW,
};
const project: z.input<typeof Project> = { id: ID, name: 'nightdokk', repo_path: '/tmp/repo', created_at: NOW };
const artifact = {
  id: ID,
  session_id: ID,
  direction: 'agent_output',
  mime_type: 'text/markdown',
  size_bytes: 512,
  created_at: NOW,
} as const;
const limit: z.input<typeof LimitWindow> = {
  provider: 'claude',
  account_id: 'default',
  window_kind: '5h',
  source: 'provider_telemetry',
  updated_at: NOW,
};

it('valid construction of all domain models', () => {
  expect(create(Node, { ...node, capabilities: ['cpu', 'xvfb', 'cpu'], last_heartbeat_at: NOW }).capabilities).toEqual(['cpu', 'xvfb']);
  expect(create(Node, node).transport.kind).toBe('local');
  const transport = { kind: 'remote_agent', endpoint: 'https://node.internal:8443' } as const;
  expect(create(Node, { ...node, transport, capabilities: ['cpu', 'gpu'], status: 'degraded' }).transport.kind).toBe('remote_agent');
  const theme = { accent_color: '#3B82F6', background_style: 'tint', badge_icon: 'cpu' } as const;
  expect(create(Project, { ...project, worktrees_root: '/tmp/worktrees', theme }).theme).toEqual(theme);
  expect(create(Project, project)).toEqual({
    ...project,
    worktrees_root: null,
    default_branch: 'main',
    theme: { accent_color: null, background_style: null, badge_icon: null },
  });
  const sha256 = 'cff700de023d02dd17f5229ca5508953d864afa5e98bf4840d6aa50b9caf57e7';
  expect(() =>
    create(ConfigSnapshot, { id: ID, kind: 'session', sha256, payload_json: '{"provider":"claude"}', created_at: NOW }),
  ).not.toThrow();
  const link = { run_id: idOf(2), step_id: 'plan' };
  expect(aSession({ state: 'paused_limit', paused_limit: { resume_at: NOW }, orchestrator: link }).orchestrator).toEqual(link);
  expect(aSession({ state: 'paused_limit', paused_limit: { resume_at: NOW } }).paused_limit).toEqual({ resume_at: NOW });
  const event = { id: 1, session_id: ID, kind: 'state_changed', payload_json: '{"to":"paused_limit"}', created_at: NOW } as const;
  expect(create(DomainEvent, event)).toEqual(event);
  const usage = {
    id: 1,
    session_id: ID,
    provider: 'claude',
    account_id: 'default',
    model: 'claude-sonnet',
    input_tokens: 100,
    output_tokens: 50,
    cache_read_tokens: 20,
    cache_write_tokens: 10,
    recorded_at: NOW,
  };
  expect(create(TokenUsage, usage)).toEqual(usage);
  expect(create(LimitWindow, limit)).toEqual({ ...limit, remaining_pct: null, resets_at: null });
  expect(create(Artifact, { ...artifact, relative_path: 'reports/summary.md' }).relative_path).toBe('reports/summary.md');
  const worktree = { path: '/tmp/repo', branch: 'main', head_sha: 'a'.repeat(40) };
  expect(create(WorktreeInfo, worktree)).toEqual(worktree);
  expect(create(WorktreeStatus, { ...worktree, is_dirty: true }).is_dirty).toBe(true);
});

it('remote transport requires endpoint', () => {
  expect(() => read(RemoteAgentTransport, {})).toThrow('endpoint');
  expect(() => read(RemoteAgentTransport, { kind: 'remote_agent' })).toThrow('endpoint');
  expect(() => read(Node, { ...node, transport: { kind: 'remote_agent' } })).toThrow('endpoint');
});

it('node capabilities must include cpu', () => {
  expect(() => create(Node, { ...node, capabilities: ['gpu'] })).toThrow("Node capabilities must always include 'cpu'");
});

it('limit window bounds and rate limit signal', () => {
  const signal = { ...limit, source: 'rate_limit_signal' } as const;
  expect(create(LimitWindow, { ...signal, remaining_pct: 0 }).remaining_pct).toBe(0);
  for (const wrong of [
    { ...limit, remaining_pct: 100.01 },
    { ...limit, window_kind: '7d' as const, remaining_pct: -0.01 },
    { ...signal, remaining_pct: 10 },
    { ...signal, remaining_pct: null },
  ]) {
    expect(() => create(LimitWindow, wrong)).toThrow(/remaining_pct/);
  }
});

it('config snapshot sha256 mismatch rejected', () => {
  const fields = { id: ID, kind: 'session', sha256: '0'.repeat(64), payload_json: '{"provider":"claude"}', created_at: NOW } as const;
  expect(() => create(ConfigSnapshot, fields)).toThrow('sha256 does not match payload_json digest');
});

it('naive datetime rejected', () => {
  expect(() => read(Project, { ...project, created_at: '2026-12-11T12:00:00' })).toThrow('created_at');
});

it('relative paths rejected', () => {
  expect(() => create(Project, { ...project, repo_path: 'relative/repo' })).toThrow('repo_path must be an absolute path');
  expect(() => create(Project, { ...project, worktrees_root: 'relative/wt' })).toThrow('worktrees_root must be an absolute path');
  expect(() => create(WorktreeInfo, { path: 'relative/wt', branch: 'main', head_sha: 'a'.repeat(40) })).toThrow(
    'WorktreeInfo.path must be an absolute path',
  );
});

it('artifact invalid paths rejected', () => {
  for (const relative_path of ['', '/etc/passwd', '../secret.txt', 'a/../b/file.png']) {
    expect(() => create(Artifact, { ...artifact, relative_path })).toThrow('relative_path');
  }
});

it('domain event payload size limit', () => {
  const event = { id: 1, session_id: ID, kind: 'tool_call', created_at: NOW } as const;
  expect(create(DomainEvent, { ...event, payload_json: 'x'.repeat(8192) }).payload_json).toHaveLength(8192);
  expect(() => create(DomainEvent, { ...event, payload_json: 'x'.repeat(8193) })).toThrow('8192');
  expect(() => create(DomainEvent, { ...event, payload_json: 'é'.repeat(4097) })).toThrow('8192');
});

it('models are frozen', () => {
  const found = create(Project, project);
  expect(() => Object.assign(found, { name: 'mutated' })).toThrow(TypeError);
  expect(() => Object.assign(found.theme, { badge_icon: 'x' })).toThrow(TypeError);
});

it('every event kind has a payload model', () => {
  const kinds = ['state_changed', 'tool_call', 'input_requested', 'user_reply', 'warning', 'network_blocked'];
  expect(Object.keys(EVENT_PAYLOADS)).toEqual(kinds);
  expect(DomainEvent.unwrap().shape.kind.options).toEqual(kinds);
  expect(JSON.stringify(create(TruncatedPayload, {}))).toBe('{"truncated":true}');
});

it('a report about the network names 1 to 20 hosts', () => {
  const report = (length: number) => () =>
    create(EVENT_PAYLOADS.network_blocked, { hosts: Array.from({ length }, () => ({ host: 'example.com', count: 1 })), more_hosts: 0 });
  expect(report(0)).toThrow('hosts');
  expect(report(1)().hosts).toHaveLength(1);
  expect(report(20)().hosts).toHaveLength(20);
  expect(report(21)).toThrow('hosts');
});

it('the kind decides the shape of a fetched branch and of a failure', () => {
  expect(create(BranchFetch, { kind: 'up_to_date', at: NOW })).toEqual({ kind: 'up_to_date', at: NOW, head: null });
  expect(() => read(BranchFetch, { kind: 'failed', at: NOW })).toThrow('error');
  const rounds = { kind: 'rounds_exhausted', step_id: 'work', rounds: 6 } as const;
  expect(create(WorkflowFailure, rounds)).toEqual({ ...rounds, cause: 'checks' });
  expect(() => create(WorkflowFailure, { ...rounds, rounds: 0 })).toThrow('rounds');
});

it('a new pull request, judgement, return and hold start with nothing known', () => {
  expect(Object.values(create(RunPullRequest, {}))).toEqual(Array.from({ length: 10 }, () => null));
  expect(create(Judgement, { verdict: 'waiting' })).toEqual({ verdict: 'waiting', checks: [], passed: 0, total: 0, conflict: false });
  const returned = { run_id: ID, number: 1, source: 'checks', session_id: ID, new_agent: false, created_at: NOW } as const;
  expect(create(RunReturn, returned)).toEqual({ ...returned, commit_sha: null, report: null });
  expect(create(QueueHold, { kind: 'github', message: 'Waiting' })).toEqual({
    kind: 'github',
    provider: null,
    message: 'Waiting',
    until: null,
  });
});
