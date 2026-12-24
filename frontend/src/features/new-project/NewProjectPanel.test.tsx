import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLONE_DELAY_MS } from '@/mocks/cloneRemote';
import { PrototypeStoreProvider } from '@/prototype/store';
import { NewProjectPanel } from './NewProjectPanel';
import { useProjectsStore } from '@/store/projects';

function ProjectNames() {
  const { projects } = useProjectsStore();
  return <output aria-label="Projects">{projects.map((project) => `${project.name}:${project.key}`).join(' ')}</output>;
}

function renderPanel() {
  render(
    <PrototypeStoreProvider>
      <NewProjectPanel />
      <ProjectNames />
    </PrototypeStoreProvider>,
  );
}

const remote = () => screen.getByLabelText('Git remote');
const folder = () => screen.getByLabelText('Folder');
const key = () => screen.getByLabelText('Key prefix');
const submit = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Clone project' }));
};

describe('NewProjectPanel', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts with empty fields that do not look filled in', () => {
    renderPanel();
    for (const field of [remote(), folder(), key()]) expect(field).toHaveValue('');
    expect(remote()).not.toHaveAttribute('placeholder', expect.stringMatching(/my-api/));
  });

  it('suggests the folder and key from the remote and says where the project goes', () => {
    renderPanel();
    fireEvent.change(remote(), { target: { value: 'git@github.com:you/my-api.git' } });
    expect(folder()).toHaveValue('my-api');
    expect(key()).toHaveValue('MA');
    expect(screen.getByText('projects/my-api')).toBeInTheDocument();
    expect(screen.getByText('projects-configs/my-api.yml')).toBeInTheDocument();

    fireEvent.change(folder(), { target: { value: 'orbit' } });
    expect(key()).toHaveValue('OR');
    fireEvent.change(key(), { target: { value: 'API' } });
    fireEvent.change(remote(), { target: { value: 'git@github.com:you/other.git' } });
    expect(folder()).toHaveValue('orbit');
    expect(key()).toHaveValue('API');
  });

  it('shows each problem next to its field', () => {
    renderPanel();
    submit();
    expect(remote()).toHaveAccessibleDescription(/Enter the git remote to clone/);
    expect(folder()).toHaveAccessibleDescription(/Enter a folder name/);
    expect(key()).toHaveAccessibleDescription(/Enter a key prefix/);

    fireEvent.change(remote(), { target: { value: 'github.com/you/nightdokk' } });
    fireEvent.change(folder(), { target: { value: 'nightdokk' } });
    fireEvent.change(key(), { target: { value: 'ND' } });
    expect(remote()).toHaveAccessibleDescription(/^Use an HTTPS remote/);
    expect(folder()).toHaveAccessibleDescription(/projects\/nightdokk is already a project/);
    expect(key()).toHaveAccessibleDescription(/Another project already uses ND/);

    fireEvent.change(folder(), { target: { value: 'My_API' } });
    fireEvent.change(key(), { target: { value: 'm' } });
    expect(folder()).toHaveAccessibleDescription(/^Use lower-case letters/);
    expect(key()).toHaveAccessibleDescription(/^Use 2 to 5 upper-case Latin letters/);
    expect(screen.queryByRole('list', { name: 'Clones' })).toBeNull();
  });

  it('clones a project, then shows it ready in the list of projects', () => {
    renderPanel();
    fireEvent.change(remote(), { target: { value: 'https://github.com/you/my-api.git' } });
    fireEvent.change(folder(), { target: { value: 'my-api' } });
    fireEvent.change(key(), { target: { value: 'MA' } });
    submit();

    const row = screen.getByRole('listitem', { name: 'my-api clone' });
    expect(within(row).getByText('Cloning')).toBeInTheDocument();
    for (const field of [remote(), folder(), key()]) expect(field).toHaveValue('');
    expect(screen.getByLabelText('Projects')).not.toHaveTextContent('my-api');

    fireEvent.change(remote(), { target: { value: 'https://github.com/you/my-api.git' } });
    expect(key()).toHaveValue('MAP');
    submit();
    expect(folder()).toHaveAccessibleDescription(/projects\/my-api is already a project/);

    act(() => {
      vi.advanceTimersByTime(CLONE_DELAY_MS);
    });
    expect(within(row).getByText('Ready')).toBeInTheDocument();
    expect(screen.getByLabelText('Projects')).toHaveTextContent('my-api:MA');

    fireEvent.click(within(row).getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('list', { name: 'Clones' })).toBeNull();
    expect(screen.getByLabelText('Projects')).toHaveTextContent('my-api:MA');
  });

  it('shows a failed clone with its message, to try again or remove', () => {
    renderPanel();
    fireEvent.change(remote(), { target: { value: 'git@github.com:you/does-not-exist.git' } });
    submit();
    act(() => {
      vi.advanceTimersByTime(CLONE_DELAY_MS);
    });

    const row = screen.getByRole('listitem', { name: 'does-not-exist clone' });
    expect(within(row).getByText('Clone failed')).toBeInTheDocument();
    expect(within(row).getByRole('alert')).toHaveTextContent('Repository not found');
    expect(screen.getByLabelText('Projects')).not.toHaveTextContent('does-not-exist');

    fireEvent.click(within(row).getByRole('button', { name: 'Try again' }));
    expect(within(row).getByText('Cloning')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(CLONE_DELAY_MS);
    });
    expect(within(row).getByText('Clone failed')).toBeInTheDocument();

    fireEvent.click(within(row).getByRole('button', { name: 'Remove' }));
    expect(screen.queryByRole('listitem', { name: 'does-not-exist clone' })).toBeNull();
  });
});
