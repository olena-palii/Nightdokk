import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { PrototypeApp } from './PrototypeShell';

const IMPORT = '#/docs/grand-capital/main/docs%2Fimport.md';

function open(hash: string) {
  window.location.hash = hash;
  render(<PrototypeApp />);
}

const documents = () => within(screen.getByRole('navigation', { name: 'Documents' }));

describe('project docs', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('starts with the README of main and follows its links', async () => {
    open('#/docs/nightdokk');
    expect(screen.getByRole('article', { name: 'README.md' })).toBeVisible();
    fireEvent.click(screen.getByRole('link', { name: 'Runs' }));
    expect(await screen.findByRole('article', { name: 'docs/runs.md' })).toHaveTextContent('at most 7 times');
  });

  it('shows a folder for every project, and only the documents when one project is chosen', async () => {
    open(IMPORT);
    expect(documents().getByRole('button', { name: 'GrandCapital', expanded: true })).toBeVisible();
    fireEvent.click(documents().getByRole('button', { name: 'Nightdokk', expanded: false }));
    fireEvent.click(within(documents().getByRole('list', { name: 'Nightdokk' })).getByTitle('Nightdokk'));
    expect(await screen.findByRole('article', { name: 'README.md' })).toHaveTextContent('Nightdokk runs coding agents');
    expect(window.location.hash).toBe('#/docs/nightdokk/main/README.md');

    const filter = within(screen.getByRole('group', { name: 'Project filter' }));
    fireEvent.click(filter.getByRole('button', { name: 'GrandCapital' }));
    expect(screen.getByRole('article', { name: 'README.md' })).not.toHaveTextContent('Nightdokk runs coding agents');
    expect(documents().queryByRole('list', { name: 'GrandCapital' })).toBeNull();
    expect(documents().getByRole('button', { name: 'docs', expanded: true })).toBeVisible();
  });

  it('searches the documents of every project and names the folder of each', () => {
    open('#/docs');
    fireEvent.change(screen.getByLabelText('Search documents'), { target: { value: 'readme' } });
    const found = within(screen.getByRole('list', { name: 'Search results' })).getAllByRole('button');
    expect(found.map((row) => row.textContent)).toEqual(['NightdokkNightdokk', 'GrandCapitalGrandCapital', 'OrbitAudioOrbitAudio']);
  });

  it('says so when there is no such document', () => {
    open('#/docs/grand-capital/main/docs%2Frounding.md');
    expect(screen.getByText('There is no such document.')).toBeVisible();
  });
});
