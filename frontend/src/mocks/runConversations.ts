import type { MessageSender, StageId, StreamEvent } from '@/domain/types';

const STATEMENT_IMPORT: MessageSender = { managerId: 'statement-import', name: 'Statement import', emoji: '🏦', lead: false };
const GRAND_CAPITAL_LEAD: MessageSender = { managerId: 'lead-grand-capital', name: 'GrandCapital lead', emoji: '🧭', lead: true };
const RUN_RELIABILITY: MessageSender = { managerId: 'run-reliability', name: 'Run reliability', emoji: '🛟', lead: false };
const NIGHTDOKK_LEAD: MessageSender = { managerId: 'lead-nightdokk', name: 'Nightdokk lead', emoji: '🧭', lead: true };

type Delivery = Extract<StreamEvent, { kind: 'message' }>['delivery'];

const agent = (stage: StageId, at: string, minutesAgo: number, text: string): StreamEvent => ({
  stage,
  minutesAgo,
  at,
  kind: 'text',
  text,
});

const message = (
  stage: StageId,
  [at, minutesAgo]: readonly [string, number],
  text: string,
  { from, delivery = 'sent' }: { from?: MessageSender; delivery?: Delivery } = {},
): StreamEvent => ({ stage, minutesAgo, at, kind: 'message', text, files: [], delivery, ...(from && { from }) });

export const DUPLICATE_ROWS_CHAT: StreamEvent[] = [
  agent('work', '08:52:10', 22, 'The bank changes the date format, so rows appear twice. I am changing the check.'),
  message('work', ['08:55:04', 19], "Compare the date, the amount and the bank's number. Not the name of the payee.", {
    from: STATEMENT_IMPORT,
  }),
  agent('work', '08:58:31', 16, 'Done. I compare these three values now.'),
  message('work', ['09:03:12', 11], 'Keep the rows that are saved already. Do not delete old data.', { from: GRAND_CAPITAL_LEAD }),
  message('work', ['09:06:45', 8], 'Also show how many rows were skipped.'),
  agent('work', '09:09:02', 5, 'I will. Old rows stay, and the result says how many rows were skipped.'),
  message('work', ['09:12:20', 2], 'Add a test with two equal payments on one day.', { from: STATEMENT_IMPORT, delivery: 'queued' }),
];

export const FINDINGS_ORDER_CHAT: StreamEvent[] = [
  message('work', ['10:12:08', 23], 'Put the findings with the oldest date first.', { from: RUN_RELIABILITY }),
  message('work', ['10:15:40', 19], 'Stop. The newest findings come first, also below P1.', {
    from: NIGHTDOKK_LEAD,
    delivery: 'interrupt',
  }),
  agent('work', '10:16:02', 19, 'I stopped the current action. Newest first now. I did not follow “oldest first”: the lead’s words count more.'),
  message('work', ['10:22:17', 13], 'Stop. Do not sort on the server, the page does it.', { from: RUN_RELIABILITY, delivery: 'interrupt' }),
  agent('work', '10:22:30', 13, 'I stopped the current action. What I changed so far is kept, and the page sorts now.'),
  agent('verify', '10:31:02', 4, 'The reviewer confirmed that P0 and P1 findings stay at the top after a refresh.'),
  agent('review', '10:33:19', 2, 'We haven’t tested more than 100 findings yet. I’ll call that out in the report.'),
  message('review', ['10:34:05', 1], 'Also say how many findings are hidden.', { delivery: 'queued' }),
];

export const MERCHANT_GROUPS_CHAT: StreamEvent[] = [
  agent('verify', '01:58:10', 492, 'The totals differ from the statement. I am looking for the missing lines.'),
  message('verify', ['02:01:35', 489], 'Count refunds in the group of their purchase.', { delivery: 'cancelled' }),
];
