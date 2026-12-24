import { describe, expect, it } from 'vitest';
import { agentsRoute, formatRoute, INBOX_ROUTE, parseRoute, type PrototypeRoute } from './route';

const ROUTES: readonly [address: string, route: PrototypeRoute][] = [
  ['#/agents/requests', agentsRoute('requests')],
  ['#/agents/requests/run-104/changes', { page: 'agents', tab: 'requests', runId: 'run-104', detailTab: 'changes' }],
  ['#/agents/ready/run-103/report', { page: 'agents', tab: 'ready', runId: 'run-103', detailTab: 'report' }],
  ['#/inbox', INBOX_ROUTE],
  ['#/stages', { page: 'stages', stageKey: null }],
  ['#/stages/verify/v1', { page: 'stages', stageKey: 'verify', version: 'v1' }],
  ['#/statistics/discover', { page: 'statistics', tab: 'discover' }],
  ['#/statistics/reviews', { page: 'statistics', tab: 'reviews' }],
  ['#/issues/issues/ui-tokens', { page: 'issues', tab: 'issues', tag: 'ui-tokens' }],
  ['#/issue/new', { page: 'issues', tab: 'issues', dialog: { kind: 'create' } }],
  ['#/issue/iss-1/ui-tokens', { page: 'issues', tab: 'issues', tag: 'ui-tokens', dialog: { kind: 'edit', issueId: 'iss-1' } }],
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
    expect(parseRoute('#/agents/ready/run-103')).toMatchObject({ detailTab: 'report' });
    expect(parseRoute('#/agents/requests/run-104')).toMatchObject({ detailTab: 'chat' });
  });

  it('sends the old Requests and Ready addresses and the start page to the Agents tabs', () => {
    expect(parseRoute('#/requests')).toEqual(agentsRoute('requests'));
    expect(parseRoute('#/requests/run-104/changes')).toEqual({ ...agentsRoute('requests', 'run-104'), detailTab: 'changes' });
    expect(parseRoute('#/ready/run-103')).toEqual(agentsRoute('ready', 'run-103'));
    expect(parseRoute('#/')).toEqual(agentsRoute('requests'));
    expect(parseRoute('')).toEqual(agentsRoute('requests'));
  });
});
