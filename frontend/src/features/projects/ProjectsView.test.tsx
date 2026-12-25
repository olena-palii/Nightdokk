import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { ProjectsView } from './ProjectsView';

describe('ProjectsView', () => {
  it("shows each project's key prefix and lets its icon change", () => {
    render(
      <PrototypeStoreProvider>
        <ProjectsView />
      </PrototypeStoreProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Projects' })).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Workspace Projects' });
    for (const key of ['ND', 'GC', 'OA']) {
      expect(within(list).getByText(key)).toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole('button', { name: 'OrbitAudio icon: Headphones' }));
    const search = screen.getByRole('searchbox', { name: 'Search icons' });
    expect(search).toHaveFocus();
    fireEvent.change(search, { target: { value: 'nonexistenticon' } });
    expect(screen.getByText(/No icons found/)).toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'smart PHONE' } });
    fireEvent.click(screen.getByRole('button', { name: 'Smartphone' }));
    expect(screen.getByRole('button', { name: 'OrbitAudio icon: Smartphone' })).toHaveFocus();
    expect(screen.queryByRole('button', { name: /^(Switch to|Included|Hidden|Active)$/ })).toBeNull();
  });

  it('says a project color was saved, and undoes it back to Automatic', () => {
    render(
      <PrototypeStoreProvider>
        <ProjectsView />
      </PrototypeStoreProvider>,
    );

    const selector = screen.getByRole('combobox', { name: 'Nightdokk color' });
    expect(selector).toHaveTextContent('Automatic');
    fireEvent.click(selector);
    fireEvent.click(screen.getByRole('option', { name: 'Mint' }));
    expect(selector).toHaveTextContent('Mint');
    expect(screen.getByRole('status')).toHaveTextContent('Nightdokk color saved: Mint');

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(selector).toHaveTextContent('Automatic');
  });
});
