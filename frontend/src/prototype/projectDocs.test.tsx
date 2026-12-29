import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { askSuggested } from '@/test/askSuggested';
import { chooseValue } from '@/test/select';
import { PrototypeApp } from './PrototypeShell';

const IMPORT = '#/docs/grand-capital/fix%2Fstatement-rounding/docs%2Fimport.md';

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
    expect(screen.queryByText('Changed')).toBeNull();
    fireEvent.click(screen.getByRole('link', { name: 'Runs' }));
    expect(await screen.findByRole('article', { name: 'docs/runs.md' })).toHaveTextContent('at most 7 times');
  });

  it('marks what a branch changed, keeps the open document, and compares it with main', () => {
    open('#/docs/grand-capital/main/docs%2Fimport.md');
    chooseValue(screen.getByRole('combobox', { name: 'Branch' }), 'fix/statement-rounding');
    expect(screen.getByRole('article', { name: 'docs/import.md' })).toHaveTextContent('Every line keeps 6 decimals');
    expect(documents().getByRole('button', { name: /^Statement import/ })).toHaveTextContent('Changed');
    expect(documents().getByRole('button', { name: /^Rounding/ })).toHaveTextContent('New');
    expect(documents().getByRole('button', { name: /^Manual fixes/ })).toHaveTextContent('Deleted');
    fireEvent.click(screen.getByRole('button', { name: 'Compare with main' }));
    expect(screen.getByRole('list', { name: 'Changed lines' })).toHaveTextContent('Every line is rounded to 2 decimals');
  });

  it('shows a folder for every project, and only the documents when one project is chosen', async () => {
    open(IMPORT);
    expect(documents().getByRole('button', { name: 'GrandCapital', expanded: true })).toBeVisible();
    fireEvent.click(documents().getByRole('button', { name: 'Nightdokk', expanded: false }));
    fireEvent.click(within(documents().getByRole('list', { name: 'Nightdokk' })).getByTitle('Nightdokk'));
    expect(await screen.findByRole('article', { name: 'README.md' })).toHaveTextContent('Nightdokk runs coding agents');
    expect(window.location.hash).toBe('#/docs/nightdokk/main/README.md');
    expect(screen.getByRole('combobox', { name: 'Branch' })).toHaveTextContent('main');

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

  it('says so when a document is not on the chosen branch', () => {
    open('#/docs/grand-capital/main/docs%2Frounding.md');
    expect(screen.getByText('There is no such document on main.')).toBeVisible();
  });

  it('counts every line of a deleted document as removed', () => {
    open('#/docs/grand-capital/fix%2Fstatement-rounding/docs%2Fmanual-fixes.md');
    expect(screen.getByText(/^main to fix\/statement-rounding/)).toHaveTextContent('3 removed');
  });

  it('talks about the open document and the changes of the branch', () => {
    open(IMPORT);
    fireEvent.click(screen.getByRole('button', { name: 'Open Statement import · Manager' }));
    askSuggested('What changed?');
    const chat = screen.getByRole('dialog', { name: 'Statement import · Manager' });
    expect(chat).toHaveTextContent('docs/import.md: changed, 2 added and 2 removed');
    expect(chat).toHaveTextContent('docs/rounding.md: new');
    fireEvent.change(screen.getByLabelText('Ask Statement import · Manager'), { target: { value: 'Change this document: add CZK' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(chat).toHaveTextContent('You get it back as a pull request');
  });
});
