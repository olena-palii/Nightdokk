import { chooseValue } from '@/test/select';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';

const RUN = '11111111-1111-4111-8111-111111111111';
const USAGE = { input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0 };

const run = {
  kind: 'workflow',
  id: RUN,
  title: 'Fix the build',
  approval: null,
  state: 'running',
  reason: null,
  current_step_id: 'plan',
  stage: 'work',
  question: null,
  session_ids: [],
  steps: [],
  tags: [],
  usage: USAGE,
  created_at: '2026-01-01T10:00:00Z',
  started_at: '2026-01-01T10:00:00Z',
  finished_at: null,
  updated_at: '2026-01-01T10:05:00Z',
};

const found = {
  id: 'issue-1',
  run_id: RUN,
  source: 'review',
  found_by: 'security',
  title: 'Token is logged',
  details: 'It appears in the log.',
  priority: 'P1',
  tags: ['security'],
  decision: { kind: 'deferred', reason: 'After the release', useful: true },
  process_cause: 'No review rule for logs',
  created_at: '2026-01-01T10:06:00Z',
};

let issues: unknown[];
let sent: { method: string; url: string; body: unknown }[];
let refusal: unknown;
let hold: Promise<void> | null;
let failList: boolean;

function reply(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

function write(url: string, init: RequestInit) {
  const method = init.method ?? 'POST';
  sent.push({ method, url, body: JSON.parse(init.body as string) });
  if (refusal !== null) return reply({ detail: refusal }, 422);
  const created = method === 'POST';
  const body = created
    ? { ...found, id: 'issue-2', source: 'user', found_by: null, title: 'Login fails', decision: null }
    : { ...found, decision: { kind: 'fix_now', reason: 'It is a leak', useful: true } };
  return (hold ?? Promise.resolve()).then(() => new Response(JSON.stringify(body), { status: created ? 201 : 200 }));
}

function answer(url: string, init?: RequestInit) {
  if (init?.method === 'POST' || init?.method === 'PUT') return write(url, init);
  if (url === `/api/runs/${RUN}`) return reply(run);
  if (url === `/api/runs/${RUN}/issues`) return failList ? reply({ detail: 'down' }, 503) : reply(issues);
  if (url.startsWith('/api/runs?')) return reply([run]);
  return reply({ detail: 'down' }, 503);
}

beforeEach(() => {
  issues = [found];
  sent = [];
  refusal = null;
  hold = null;
  failList = false;
  window.location.hash = `#/agents/orchestrators/${RUN}/chat`;
  vi.stubGlobal('fetch', answer);
});

afterEach(() => vi.unstubAllGlobals());

async function openIssues() {
  render(<App />);
  return screen.findByRole('region', { name: 'Issues' });
}

describe('the issues of a run', () => {
  it('lists each issue with where it came from, its decision and why the process let it happen', async () => {
    const list = await openIssues();
    expect(await within(list).findByText('Token is logged')).toBeInTheDocument();
    expect(list).toHaveTextContent('Review step · security');
    expect(list).toHaveTextContent('Deferred · useful: After the release');
    expect(list).toHaveTextContent('Why the process let it happen: No review rule for logs');
  });

  it('shows where an issue arose in one line, and no line without an origin', async () => {
    issues = [
      { ...found, origin: { stage: 'Agent review', step: 'Security review', agent: 'Dusk', version: 3 } },
      { ...found, id: 'issue-2', source: 'user', found_by: null, title: 'Login fails' },
    ];
    const list = await openIssues();
    expect(await within(list).findByText('Agent review · Security review · v3')).toBeInTheDocument();
    expect(within(list).getAllByText(/ · v\d/)).toHaveLength(1);
  });

  it('says so when the run has no issues', async () => {
    issues = [];
    const list = await openIssues();
    expect(await within(list).findByText('No issues.')).toBeInTheDocument();
  });

  it('adds an issue as the user with its priority, tags and cause, and lists it afterwards', async () => {
    const list = await openIssues();
    fireEvent.click(await within(list).findByRole('button', { name: 'Add issue' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: '  Login fails ' } });
    chooseValue(screen.getByRole('combobox', { name: 'Priority' }), 'P0');
    fireEvent.change(screen.getByRole('textbox', { name: 'Tags, separated by commas' }), { target: { value: 'auth, , bug' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Why the process let it happen, if you know' }), { target: { value: 'No test' } });
    issues = [found, { ...found, id: 'issue-2', source: 'user', found_by: null, title: 'Login fails', decision: null }];
    fireEvent.click(screen.getByRole('button', { name: 'Add issue', description: '' }));
    expect(await screen.findByText('Login fails')).toBeInTheDocument();
    expect(sent).toEqual([
      {
        method: 'POST',
        url: `/api/runs/${RUN}/issues`,
        body: { title: 'Login fails', details: '', priority: 'P0', tags: ['auth', 'bug'], process_cause: 'No test' },
      },
    ]);
    expect(screen.queryByRole('form', { name: 'New issue' })).not.toBeInTheDocument();
  });

  it('keeps the form and shows the refusal when the issue is not accepted', async () => {
    refusal = [{ type: 'string_too_long', loc: ['body', 'title'], msg: 'String should have at most 200 characters', input: 'x' }];
    const list = await openIssues();
    fireEvent.click(await within(list).findByRole('button', { name: 'Add issue' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'Login fails' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add issue', description: '' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('String should have at most 200 characters');
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Login fails');
  });

  it('changes a decision with the current usefulness filled in, so the record is replaced whole', async () => {
    await openIssues();
    fireEvent.click(await screen.findByRole('button', { name: 'Change decision for Token is logged' }));
    const form = screen.getByRole('form', { name: 'Decision for Token is logged' });
    expect(within(form).getByRole('combobox', { name: 'Usefulness of the issue' })).toHaveAttribute('data-value', 'useful');
    chooseValue(within(form).getByRole('combobox', { name: 'Decision' }), 'fix_now');
    fireEvent.change(within(form).getByRole('textbox', { name: 'Reason' }), { target: { value: 'It is a leak' } });
    issues = [{ ...found, decision: { kind: 'fix_now', reason: 'It is a leak', useful: true } }];
    fireEvent.click(within(form).getByRole('button', { name: 'Save decision' }));
    expect(await screen.findByText(/useful: It is a leak/)).toBeInTheDocument();
    expect(sent).toEqual([
      { method: 'PUT', url: '/api/issues/issue-1/decision', body: { kind: 'fix_now', reason: 'It is a leak', useful: true } },
    ]);
  });

  it('does not save a decision without a reason', async () => {
    issues = [{ ...found, decision: null }];
    await openIssues();
    fireEvent.click(await screen.findByRole('button', { name: 'Decide Token is logged' }));
    expect(screen.getByRole('button', { name: 'Save decision' })).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Reason' }), { target: { value: '   ' } });
    expect(screen.getByRole('button', { name: 'Save decision' })).toBeDisabled();
  });

  it('keeps the form read-only and sends once while the decision is saving', async () => {
    let release = () => {};
    hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    await openIssues();
    fireEvent.click(await screen.findByRole('button', { name: 'Change decision for Token is logged' }));
    const form = screen.getByRole('form', { name: 'Decision for Token is logged' });
    fireEvent.change(within(form).getByRole('textbox', { name: 'Reason' }), { target: { value: 'It is a leak' } });
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(within(form).getByRole('textbox', { name: 'Reason' })).toHaveAttribute('readonly');
    expect(within(form).getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(sent).toHaveLength(1);
    issues = [{ ...found, decision: { kind: 'fix_now', reason: 'It is a leak', useful: true } }];
    release();
    expect(await screen.findByText(/useful: It is a leak/)).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Decision for Token is logged' })).not.toBeInTheDocument();
  });

  it('opens the next change with the decision just saved', async () => {
    await openIssues();
    fireEvent.click(await screen.findByRole('button', { name: 'Change decision for Token is logged' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Reason' }), { target: { value: 'It is a leak' } });
    issues = [{ ...found, decision: { kind: 'fix_now', reason: 'It is a leak', useful: true } }];
    fireEvent.click(screen.getByRole('button', { name: 'Save decision' }));
    expect(await screen.findByText(/useful: It is a leak/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Change decision for Token is logged' }));
    expect(screen.getByRole('textbox', { name: 'Reason' })).toHaveValue('It is a leak');
    expect(screen.getByRole('combobox', { name: 'Decision' })).toHaveAttribute('data-value', 'fix_now');
  });

  it('keeps the loaded list and says so when the list cannot be read again', async () => {
    await openIssues();
    fireEvent.click(await screen.findByRole('button', { name: 'Change decision for Token is logged' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Reason' }), { target: { value: 'It is a leak' } });
    failList = true;
    fireEvent.click(screen.getByRole('button', { name: 'Save decision' }));
    expect(await screen.findByText(/could not be refreshed/)).toBeInTheDocument();
    expect(screen.getByText('Token is logged')).toBeInTheDocument();
    expect(screen.getByText(/useful: It is a leak/)).toBeInTheDocument();
  });

  it('offers Retry when the first read fails', async () => {
    failList = true;
    const list = await openIssues();
    expect(await within(list).findByText(/could not be loaded/)).toBeInTheDocument();
    failList = false;
    fireEvent.click(within(list).getByRole('button', { name: 'Retry' }));
    expect(await within(list).findByText('Token is logged')).toBeInTheDocument();
  });

  it('refuses too many or too long tags before sending, naming the field', async () => {
    const list = await openIssues();
    fireEvent.click(await within(list).findByRole('button', { name: 'Add issue' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'Login fails' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Tags, separated by commas' }), { target: { value: 'a'.repeat(51) } });
    expect(screen.getByRole('alert')).toHaveTextContent('Tags: each tag is at most 50 characters.');
    expect(screen.getByRole('button', { name: 'Add issue', description: '' })).toBeDisabled();
    expect(sent).toHaveLength(0);
  });
});
