import { describe, expect, it } from 'vitest';
import { agentsRoute, formatRoute, parseRoute, sessionsRoute, type PrototypeRoute, currentAddress } from './route';

const ROUTES: readonly [address: string, route: PrototypeRoute][] = [
  ['#/runs/requests', agentsRoute('requests')],
  ['#/runs/requests/run-104/changes', { page: 'agents', tab: 'requests', runId: 'run-104', detailTab: 'changes' }],
  ['#/runs/ready/run-103/report', { page: 'agents', tab: 'ready', runId: 'run-103', detailTab: 'report' }],
  ['#/sessions/active', sessionsRoute('active')],
  ['#/sessions/archived/session-57/chat', sessionsRoute('archived', 'session-57')],
  ['#/stages', { page: 'stages', stageKey: null }],
  ['#/project-setup', { page: 'project-setup', projectId: null }],
  ['#/stages/profile/Low%20cost', { page: 'stages', stageKey: null, profile: 'Low cost' }],
  ['#/stages/verify/v1', { page: 'stages', stageKey: 'verify', version: 'v1' }],
  ['#/history', { page: 'history' }],
  ['#/history/rollbacks', { page: 'history', tab: 'rollbacks' }],
  ['#/history/at/rollback-1', { page: 'history', at: 'rollback-1' }],
  ['#/statistics/compare', { page: 'statistics', tab: 'compare' }],
  ['#/statistics/reviews', { page: 'statistics', tab: 'reviews', part: 'findings' }],
  ['#/statistics/reviews/cost', { page: 'statistics', tab: 'reviews', part: 'cost' }],
  ['#/statistics/reviews/comments', { page: 'statistics', tab: 'reviews', part: 'comments' }],
  ['#/issues/issues/ui-tokens', { page: 'issues', tab: 'issues', tag: 'ui-tokens' }],
  ['#/issue/new', { page: 'issues', tab: 'issues', dialog: { kind: 'create' } }],
  ['#/issue/iss-1/ui-tokens', { page: 'issues', tab: 'issues', tag: 'ui-tokens', dialog: { kind: 'edit', issueId: 'iss-1' } }],
  ['#/task/tsk-4', { page: 'task', taskId: 'tsk-4' }],
  ['#/blind-tests', { page: 'blind-tests', view: 'list' }],
  ['#/blind-tests/new', { page: 'blind-tests', view: 'new' }],
  ['#/blind-tests/bt-1', { page: 'blind-tests', view: 'test', testId: 'bt-1' }],
];

describe('routes', () => {
  it.each(ROUTES)('%s keeps its page, entity, filter and tab across a reload', (address, route) => {
    expect(formatRoute(route)).toBe(address);
    expect(formatRoute(parseRoute(address))).toBe(address);
  });

  it('opens Ready on the report and Requests on the chat', () => {
    expect(parseRoute('#/runs/ready/run-103')).toMatchObject({ detailTab: 'report' });
    expect(parseRoute('#/runs/requests/run-104')).toMatchObject({ detailTab: 'chat' });
  });

  it.each([
    ['#/agents', '#/runs'],
    ['#/agents/', '#/runs/'],
    ['#/agents/done/run-111/issues', '#/runs/done/run-111/issues'],
    ['#/agents?from=mail', '#/runs?from=mail'],
    ['#/agents/sessions/run-104', '#/agents/sessions/run-104'],
    ['#/agentsmith', '#/agentsmith'],
  ])('renames the old address %s to %s', (old, now) => {
    expect(currentAddress(old)).toBe(now);
  });

  it.each([
    ['#/agents', '#/runs/orchestrators'],
    ['#/agents/requests/run-104/changes', '#/runs/requests/run-104/changes'],
    ['#/agents/sessions', '#/sessions/active'],
    ['#/agents/sessions/run-104/effort', '#/sessions/active/run-104/effort'],
    ['#/agents/sessions/run-104/overview/plan', '#/sessions/active/run-104/plan'],
    ['#/run/run-104/overview/plan', '#/run/run-104/plan'],
    ['#/statistics/history', '#/history'],
    ['#/knowledge', '#/notes'],
    ['#/knowledge/note-3', '#/notes/note-3'],
  ])('reads the old address %s as %s', (old, now) => {
    expect(formatRoute(parseRoute(old))).toBe(now);
  });

  it('opens Requests on the start page', () => {
    expect(parseRoute('#/')).toEqual(agentsRoute('requests'));
    expect(parseRoute('')).toEqual(agentsRoute('requests'));
  });
});
