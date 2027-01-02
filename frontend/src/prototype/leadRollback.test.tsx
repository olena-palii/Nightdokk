import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Decider, ProjectSetups } from '@/domain/projectSetup';
import { PROJECT_SETUPS } from '@/mocks/projectSetups';
import { askSuggested } from '@/test/askSuggested';
import { PrototypeApp } from './PrototypeShell';

const PROVEN = 'The queue on a run stays empty';
const UNPROVEN = 'The chat is hard to read on my phone';

const starting = (decides: Decider): ProjectSetups =>
  Object.fromEntries(Object.entries(PROJECT_SETUPS).map(([id, setup]) => [id, { ...setup, decides }]));

function report(problem: string, setups?: ProjectSetups) {
  window.history.replaceState(null, '', '#/history');
  render(<PrototypeApp setups={setups} />);
  fireEvent.click(screen.getByRole('button', { name: 'Open Nightdokk lead' }));
  askSuggested(problem);
}
const chat = () => within(screen.getByRole('dialog', { name: 'Nightdokk lead' }));
const say = (text: string) => {
  fireEvent.change(chat().getByRole('textbox', { name: 'Ask Nightdokk lead' }), { target: { value: text } });
  fireEvent.click(chat().getByRole('button', { name: 'Send' }));
};
const rolledBack = (title: string) => screen.queryByRole('heading', { name: `Rollback of “${title}”` });

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe('a problem that you report to the lead', () => {
  it('is rolled back by the lead with Auto when the cause is proven, and the history names the lead', () => {
    report(PROVEN);
    expect(chat().getByText(/I rolled back/)).toBeInTheDocument();
    expect(rolledBack('Show the queue on the page of a run')).toBeInTheDocument();
    expect(screen.getByText(`Rolled back by the lead: “${PROVEN}”`)).toBeInTheDocument();
  });

  it('is only asked about with Auto when the cause is not proven, and rolled back after your yes', () => {
    report(UNPROVEN);
    expect(chat().getByText(/Shall I roll it back\?/)).toBeInTheDocument();
    expect(rolledBack('Keep the chat open on a narrow screen')).not.toBeInTheDocument();
    say('yes');
    expect(rolledBack('Keep the chat open on a narrow screen')).toBeInTheDocument();
  });

  it('stays as it is after you said no, also when you say yes later', () => {
    report(UNPROVEN);
    say('No, leave it');
    say('yes');
    expect(rolledBack('Keep the chat open on a narrow screen')).not.toBeInTheDocument();
  });

  it('still counts your yes after you looked at another page', async () => {
    report(UNPROVEN);
    const go = (hash: string) =>
      act(() => {
        window.location.hash = hash;
        fireEvent(window, new HashChangeEvent('hashchange'));
      });
    go('#/home');
    go('#/history');
    if (!screen.queryByRole('dialog', { name: 'Nightdokk lead' })) {
      fireEvent.click(screen.getByRole('button', { name: 'Open Nightdokk lead' }));
    }
    await screen.findByRole('dialog', { name: 'Nightdokk lead' });
    say('yes');
    expect(rolledBack('Keep the chat open on a narrow screen')).toBeInTheDocument();
  });

  it('is rolled back again after you brought the change back', () => {
    report(PROVEN);
    fireEvent.click(screen.getByRole('button', { name: 'Rollback Rollback of “Show the queue on the page of a run”' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'What was wrong?' })).getByRole('button', { name: 'Rollback' }));
    say('the queue is still empty');
    expect(chat().getAllByText(/I rolled back/)).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Rollback “Show the queue on the page of a run” brought back' })).not.toBeInTheDocument();
  });

  it('is only suggested with Always you', () => {
    report(PROVEN, starting('you'));
    expect(chat().getByText(/I suggest a rollback/)).toBeInTheDocument();
    expect(rolledBack('Show the queue on the page of a run')).not.toBeInTheDocument();
  });

  it('is rolled back with Always the agents also when the cause is not proven', () => {
    report(UNPROVEN, starting('agents'));
    expect(rolledBack('Keep the chat open on a narrow screen')).toBeInTheDocument();
  });
});
