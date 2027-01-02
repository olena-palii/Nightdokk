import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { PrototypeApp } from './PrototypeShell';
import { ALWAYS_YOU } from '@/test/alwaysYou';
import type { LeadProfile } from '@/domain/leadSetup';

const DESIGN = 'A container sees only the folders it needs';
const READ = 'May an agent read your other projects?';
const FOLDER = 'What happens when an agent needs one more folder?';

function open(hash: string, leadProfiles?: readonly LeadProfile[]) {
  window.history.replaceState(null, '', hash);
  render(<PrototypeApp leadProfiles={leadProfiles} />);
}
const go = (hash: string) => {
  window.location.hash = hash;
  fireEvent(window, new HashChangeEvent('hashchange'));
};
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const needsYou = () => within(screen.getByRole('region', { name: /^Needs you/ }));
const answer = (question: string, text: string) =>
  fireEvent.change(screen.getByRole('textbox', { name: `Answer to: ${question}` }), { target: { value: text } });
const returnHome = async (action: () => void) => {
  const moved = new Promise<void>((resolve) => {
    const arrived = () => {
      if (window.location.hash !== '#/home') return;
      window.removeEventListener('popstate', arrived);
      resolve();
    };
    window.addEventListener('popstate', arrived);
  });
  action();
  await act(async () => {
    await moved;
  });
};

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe('a design with questions on Home', () => {
  it('has one row that says how many questions there are and who asks', () => {
    open('#/home');

    const row = within(
      needsYou()
        .getByRole('button', { name: `Answer: ${DESIGN}` })
        .closest('li') as HTMLElement,
    );
    expect(row.getByText('Design, 2 questions ·')).toBeVisible();
    expect(row.getByText('Nightdokk lead')).toBeVisible();
    expect(needsYou().queryByText(READ)).not.toBeInTheDocument();
  });

  it('opens the questions above the design, and keeps the rest open after a part of the answers', () => {
    open('#/home');
    press(`Answer: ${DESIGN}`);

    const pane = within(screen.getByRole('region', { name: DESIGN }));
    expect(pane.getByRole('article', { name: 'Text of the design' })).toBeVisible();
    expect(pane.queryByRole('tab', { name: /^Questions/ })).not.toBeInTheDocument();
    expect(pane.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(pane.getByText('The design is approved with your answers.')).toBeVisible();

    answer(FOLDER, 'It asks you');
    expect(pane.getByText('The design waits until you answer all of them.')).toBeVisible();
    press('Send 1 answer');

    expect(screen.queryByRole('textbox', { name: `Answer to: ${FOLDER}` })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: `Answer to: ${READ}` })).toBeVisible();
    expect(screen.getByText('Design, 1 question ·')).toBeVisible();
  });

  it('drops the row once every question is answered, and the design is then approved', async () => {
    open('#/home');
    press(`Answer: ${DESIGN}`);
    press(/No, only the project it works on/);
    press(/It asks you/);
    await returnHome(() => press('Send 2 answers'));

    expect(screen.queryByRole('button', { name: `Answer: ${DESIGN}` })).not.toBeInTheDocument();
    go('#/designs/design-34');
    expect(screen.getByText(/You approved this text/)).toBeVisible();
    expect(screen.queryByRole('tab', { name: /^Questions/ })).not.toBeInTheDocument();
  });

  it('waits for your approval after your answers when every design is yours to approve', () => {
    open('#/designs/design-34', ALWAYS_YOU);
    fireEvent.click(screen.getByRole('tab', { name: /^Questions\s*2/ }));
    expect(screen.getByText('Approve appears once your answers are in the design.')).toBeVisible();
    press(/No, only the project it works on/);
    press(/It asks you/);
    press('Send 2 answers');

    expect(screen.queryByText(/approved this text/)).not.toBeInTheDocument();
    press('Approve');
    expect(screen.getByText(/You approved this text/)).toBeVisible();
  });
});

describe('the page of a design with questions', () => {
  it('opens on the text, and keeps the answered questions in the history of the story', () => {
    open('#/designs/design-34');
    expect(screen.getByRole('tab', { name: 'Text' })).toHaveAttribute('aria-selected', 'true');

    fireEvent.click(screen.getByRole('tab', { name: /^Questions\s*2/ }));
    answer(READ, 'No');
    answer(FOLDER, 'It asks you');
    press('Send 2 answers');

    expect(screen.queryByRole('tab', { name: /^Questions/ })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Text' })).toHaveFocus();
    fireEvent.click(screen.getByRole('tab', { name: /^History/ }));
    const answers = within(screen.getByRole('list', { name: 'Your answers' }));
    expect(answers.getByText(FOLDER)).toBeVisible();
    expect(answers.getByText('It asks you')).toBeVisible();
  });
});

describe('the Questions tab of a manager', () => {
  it('shows its own questions, then those of its designs, and an answer there counts everywhere', () => {
    open('#/manager/run-reliability/questions');
    const headings = screen.getAllByRole('heading').map(({ textContent }) => textContent);
    expect(headings.indexOf(DESIGN)).toBeGreaterThan(headings.findIndex((text) => text.includes('?')));
    expect(screen.getByRole('tab', { name: /^Questions\s*7/ })).toBeVisible();

    answer(FOLDER, 'It asks you');
    const design = within(screen.getByRole('region', { name: DESIGN }));
    fireEvent.click(design.getByRole('button', { name: 'Send 1 answer' }));

    expect(screen.getByRole('tab', { name: /^Questions\s*6/ })).toBeVisible();
    go('#/designs/design-34');
    expect(screen.getByRole('tab', { name: /^Questions\s*1/ })).toBeVisible();
  });

  it('is not repeated in the questions of the manager on Home', () => {
    open('#/home/questions/run-reliability');

    expect(screen.getByRole('region', { name: /Run reliability · 5 questions/ })).toBeVisible();
    expect(screen.queryByRole('textbox', { name: `Answer to: ${FOLDER}` })).not.toBeInTheDocument();
  });
});
