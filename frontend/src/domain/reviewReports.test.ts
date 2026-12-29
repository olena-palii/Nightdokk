import { describe, expect, it } from 'vitest';
import { createRun } from '@/mocks/createRun';
import { changeSizes, heatKey, issueHeat, issuesByProfile, lineChanges, sizeVsIssues, TOP_TAGS, type ChangeSize } from './reviewReports';
import type { ReviewFinding, Run } from './types';

const issue = (foundBy: string | null, tags: readonly string[], status: ReviewFinding['status'] = 'fixed'): ReviewFinding => ({
  id: `${String(foundBy)}-${tags.join('-')}-${status}`,
  priority: 'P2',
  title: 'Paint is wet',
  location: 'src/rocket.ts',
  status,
  foundBy,
  tags,
});
const pr = {
  number: 7,
  title: 'Rocket',
  state: 'merged' as const,
  checks: { passed: 1, failed: 0, pending: 0 },
  review: 'approved' as const,
  conflict: false,
  unresolvedComments: 0,
  unavailableReason: null,
};
const run = (id: string, overrides: Partial<Run> = {}) =>
  createRun({
    id,
    projectId: 'acme-rocket',
    title: `Rocket ${id}`,
    model: 'claude-sonnet',
    effort: 'medium',
    status: { state: 'completed' },
    stage: 'review',
    now: 'Done',
    branch: 'feat/rocket',
    ...overrides,
  });

describe('changeSizes', () => {
  it('lists runs with a pull request, oldest first, with their lines and issues', () => {
    const runs = [
      run('new', {
        pr,
        updatedMinAgo: 10,
        files: [
          { path: 'a', added: 5, removed: 1, uncommitted: false },
          { path: 'b', added: 2, removed: 3, uncommitted: false },
        ],
        findings: [issue('reviewer', ['tests'])],
      }),
      run('old', { pr, updatedMinAgo: 3000, files: [{ path: 'a', added: 1, removed: 0, uncommitted: false }] }),
      run('no-pr', { files: [{ path: 'a', added: 9, removed: 9, uncommitted: false }] }),
    ];
    expect(changeSizes(runs).map(({ runId, added, removed, issues }) => [runId, added, removed, issues])).toEqual([
      ['old', 1, 0, 0],
      ['new', 7, 4, 1],
    ]);
  });

  it('is empty without runs, and a run without files changes no lines', () => {
    expect(changeSizes([])).toEqual([]);
    expect(lineChanges(run('none'))).toEqual({ added: 0, removed: 0 });
  });
});

describe('issuesByProfile', () => {
  const runs = [
    run('a', {
      profile: 'careful',
      findings: [issue('reviewer', ['tests']), issue('security-audit', ['types'], 'dismissed'), issue(null, ['tests'])],
    }),
    run('b', { profile: 'careful', findings: [issue('reviewer', ['types'], 'open')] }),
    run('c', { profile: 'quick' }),
  ];
  const [careful, quick] = issuesByProfile(runs);

  it("counts the issues that any reviewer logged in a profile's runs, leaving out issues you logged", () => {
    expect(careful).toEqual({ profile: 'careful', logged: 3, useful: 1, notUseful: 1, undecided: 1, usefulShare: 0.5 });
  });

  it('keeps a profile whose reviews logged nothing, with no share', () => {
    expect(quick).toEqual({ profile: 'quick', logged: 0, useful: 0, notUseful: 0, undecided: 0, usefulShare: null });
  });

  it('is empty without runs', () => {
    expect(issuesByProfile([])).toEqual([]);
  });
});

describe('issueHeat', () => {
  const runs = [
    run('a', { profile: 'careful', findings: [issue('reviewer', ['tests', 'types']), issue('security-audit', ['tests'])] }),
    run('b', { profile: 'quick', findings: [issue('reviewer', ['tests'], 'dismissed'), issue(null, ['ui-tokens'])] }),
  ];
  const heat = issueHeat(runs);
  const sum = (totals: ReadonlyMap<string, number>) => [...totals.values()].reduce((all, value) => all + value, 0);

  it('counts each profile and tag, busiest first, leaving out issues you logged', () => {
    expect(heat.profiles).toEqual(['careful', 'quick']);
    expect(heat.tags).toEqual(['tests', 'types']);
    expect(heat.cells.get(heatKey('careful', 'tests'))).toBe(2);
    expect(heat.cells.get(heatKey('quick', 'types'))).toBeUndefined();
    expect(heat.peak).toBe(2);
  });

  it('has row and column totals that each add up to the sum of the cells', () => {
    expect(heat.total).toBe(sum(heat.cells));
    expect(sum(heat.profileTotals)).toBe(heat.total);
    expect(sum(heat.tagTotals)).toBe(heat.total);
  });

  it(`keeps only the ${String(TOP_TAGS)} most frequent tags, and totals that count only those`, () => {
    const names = Array.from({ length: TOP_TAGS + 2 }, (_, index) => `tag-${String(index).padStart(2, '0')}`);
    const often = names.slice(2).flatMap((tag) => [issue('reviewer', [tag]), issue('security-audit', [tag])]);
    const cut = issueHeat([
      run('a', { profile: 'careful', findings: [...often, issue('reviewer', [names[0] ?? ''])] }),
      run('b', { profile: 'quick', findings: [issue('reviewer', [names[1] ?? ''])] }),
    ]);
    expect(cut.tags).toEqual(names.slice(2));
    expect(cut.allTags).toBe(names.length);
    expect(cut.total).toBe(2 * TOP_TAGS);
    expect(cut.profileTotals.get('careful')).toBe(2 * TOP_TAGS);
    expect(cut.profileTotals.get('quick')).toBe(0);
  });

  it('is empty without runs', () => {
    expect(issueHeat([])).toMatchObject({ profiles: [], tags: [], total: 0, peak: 0 });
  });
});

describe('sizeVsIssues', () => {
  const size = (lines: number, issues: number): ChangeSize => ({
    runId: String(lines),
    title: 'Rocket',
    day: '2026-12-01',
    added: lines,
    removed: 0,
    issues,
  });

  it('compares the issues per run of changes above and below the median size', () => {
    expect(sizeVsIssues([size(10, 0), size(20, 1), size(300, 3), size(400, 1)])).toEqual({
      medianLines: 300,
      smaller: { runs: 2, issuesPerRun: 0.5 },
      larger: { runs: 2, issuesPerRun: 2 },
    });
  });

  it('says nothing with fewer than two changes', () => {
    expect(sizeVsIssues([size(10, 1)])).toBeNull();
    expect(sizeVsIssues([])).toBeNull();
  });
});
