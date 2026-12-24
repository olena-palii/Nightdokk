import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ProjectFilterBar } from './ProjectFilterBar';

describe('ProjectFilterBar', () =>
  it('selects a single project or all projects', () => {
    const onSelectProject = vi.fn();
    const onSelectAll = vi.fn();
    render(
      <ProjectFilterBar
        projects={[
          {
            id: 'p1',
            name: 'Nightdokk',
            key: 'ND',
            repoPath: '/r1',
            worktreesRoot: '/w1',
            icon: 'Folder',
            vaultFolder: 'v1',
            paletteId: null,
          },
          {
            id: 'p2',
            name: 'GrandCapital',
            key: 'GC',
            repoPath: '/r2',
            worktreesRoot: '/w2',
            icon: 'Folder',
            vaultFolder: 'v2',
            paletteId: 'mist',
          },
        ]}
        selectedIds={['p1']}
        onSelectProject={onSelectProject}
        onSelectAll={onSelectAll}
      />,
    );

    expect(screen.getByRole('button', { name: 'Nightdokk' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'All projects' })).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'GrandCapital' }));
    expect(onSelectProject).toHaveBeenCalledWith('p2');

    fireEvent.click(screen.getByRole('button', { name: 'All projects' }));
    expect(onSelectAll).toHaveBeenCalledTimes(1);
  }));
