import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { analyzeChangeRisks, buildAutoChangeDiagram } from './analyzeRisks';
import { ChangeGroups, ChangeRiskBanner } from './ChangeInsights';

describe('change-insights', () => {
  it('flags sensitive layers from changed file paths', () => {
    const summary = analyzeChangeRisks([
      { path: 'backend/migrations/20261219_add_col.sql', added: 10, removed: 0, uncommitted: false },
      { path: 'backend/api/routes.py', added: 20, removed: 5, uncommitted: false },
      { path: 'frontend/src/ui/Button.tsx', added: 4, removed: 2, uncommitted: false },
    ]);
    expect(summary.flags.map((flag) => flag.id)).toEqual(['migrations', 'api']);
    expect(summary.areas.length).toBe(3);
  });

  it('flags a name only when it is the whole word, not the start of another', () => {
    const flagsOf = (path: string) => analyzeChangeRisks([{ path, added: 1, removed: 0, uncommitted: false }]).flags.map((flag) => flag.id);
    expect(flagsOf('frontend/src/styles/tokens.css')).toEqual([]);
    expect(flagsOf('frontend/src/author.ts')).toEqual([]);
    expect(flagsOf('frontend/src/storefront/Cart.tsx')).toEqual([]);
    expect(flagsOf('backend/auth/login.py')).toEqual(['security']);
    expect(flagsOf('backend/src/token_store.py')).toEqual(['security']);
  });

  it('auto-generates a Mermaid diagram when changes span multiple areas', () => {
    const threeFiles = [
      { path: 'src/api/users.ts', added: 12, removed: 1, uncommitted: false },
      { path: 'src/core/user.ts', added: 8, removed: 2, uncommitted: false },
      { path: 'tests/user.test.ts', added: 30, removed: 0, uncommitted: false },
    ];
    const diagram = buildAutoChangeDiagram(threeFiles);
    expect(diagram).toContain('flowchart LR');
    expect(diagram).toContain('["src/api (1f, +12/-1)"]');
    expect(diagram).toContain('["src/core (1f, +8/-2)"]');
    expect(diagram).toContain('["tests/user.test.ts (1f, +30/-0)"]');
    const withTeams = [...threeFiles, { path: 'src/api/teams.ts', added: 3, removed: 2, uncommitted: false }];
    expect(buildAutoChangeDiagram(withTeams)).toContain('["src/api (2f, +15/-3)"]');
    const oneArea = ['users', 'teams', 'roles'].map((name) => ({ path: `src/api/${name}.ts`, added: 1, removed: 0, uncommitted: false }));
    expect(buildAutoChangeDiagram(oneArea)).toBeNull();
  });

  it('renders risk banner and grouped repetitive edits', () => {
    render(
      <>
        <ChangeRiskBanner files={[{ path: 'src/core/state_machine.py', added: 5, removed: 1, uncommitted: false }]} />
        <ChangeGroups groups={[{ summary: 'Renamed token helpers', files: ['a.ts', 'b.ts'] }]} />
      </>,
    );
    expect(screen.getByText('Core domain / state (1)')).toBeVisible();
    expect(screen.getByText('Renamed token helpers')).toBeVisible();
    expect(screen.getByText('0/2 files')).toBeVisible();
  });
});
