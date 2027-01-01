import { changePlan, firstPlan, type PlanChange, type PlanContent, type RunPlan } from '@/domain/runPlan';
import type { Run } from '@/domain/types';

interface PlanHistory extends Omit<PlanContent, 'todo'> {
  changes: readonly Omit<PlanChange, 'by'>[];
}

const WIDGET_DONE = [
  'The header shows the same limits as before in the light and dark themes.',
  'With the flag off, the header has no widget and no empty gap.',
  'Layout tests pass at phone and desktop widths.',
];
const WIDGET_SCOPE = ['Changing how limits are fetched.'];
const WIDGET_STEPS = [
  'Extract the AI Limits widget from the header and reuse the shared palette tokens.',
  'Read the widget colors from the palette of the open project.',
  'Move the widget behind its feature flag and keep each provider’s reset time visible.',
  'Check the header at narrow widths and test the enabled and disabled states.',
];
const WIDGET_PALETTE_DONE = [...WIDGET_DONE, 'The widget follows the palette when the project changes.'];

const ROUNDING_DONE = ['A test reproduces the $0.01 difference.', 'CSV totals equal the bank PDF for all 142 accounts.'];
const ROUNDING_SCOPE = ['Changing exchange rates or their source.'];
const ROUNDING_STEPS = [
  'Reproduce the discrepancy with an account that has more than 40 converted rows.',
  'Confirm whether the exporter should round each line or the statement total.',
  'Apply the chosen precision and compare CSV totals with the PDF fixtures.',
];

const IMPORT_DONE = [
  'A statement with mixed currencies is rejected and nothing is saved.',
  'The message names the first invalid row.',
  'Single-currency imports still succeed.',
];
const IMPORT_SCOPE = ['Converting between currencies during import.'];
const IMPORT_STEPS = [
  'Add a failing import fixture with USD and EUR rows.',
  'Reject a mismatched currency before persisting any rows.',
  'Reject a row with an empty currency cell.',
  'Show the first invalid row number and verify that single-currency imports still succeed.',
];
const IMPORT_EMPTY_DONE = [...IMPORT_DONE, 'A row without a currency is rejected.'];

const PLAN_HISTORIES: Record<string, PlanHistory> = {
  'run-104': {
    doneWhen: WIDGET_DONE,
    outOfScope: WIDGET_SCOPE,
    changes: [
      {
        todo: WIDGET_STEPS,
        doneWhen: WIDGET_PALETTE_DONE,
        outOfScope: WIDGET_SCOPE,
        minutesAgo: 41,
        reason: 'You chose palettes per project, so the widget has to read the palette of the open project.',
      },
      {
        todo: WIDGET_STEPS,
        doneWhen: WIDGET_PALETTE_DONE,
        outOfScope: [...WIDGET_SCOPE, 'Replacing hardcoded colors in components other than the widget.'],
        minutesAgo: 9,
        reason:
          'The reviewer asked to replace hardcoded colors in every component. That is out of scope: this task covers the widget only, and the rest is filed as an issue.',
      },
    ],
  },
  'run-105': {
    doneWhen: ROUNDING_DONE,
    outOfScope: ROUNDING_SCOPE,
    changes: [
      {
        todo: ROUNDING_STEPS,
        doneWhen: ROUNDING_DONE,
        outOfScope: ROUNDING_SCOPE,
        minutesAgo: 14,
        reason: 'The work agent found the difference only in accounts with more than 40 converted rows.',
      },
      {
        todo: [...ROUNDING_STEPS.slice(0, 1), 'Add a refund to the same test case.', ...ROUNDING_STEPS.slice(1)],
        doneWhen: [...ROUNDING_DONE, 'Refund rows keep their sign in the export.'],
        outOfScope: ROUNDING_SCOPE,
        minutesAgo: 11,
        reason: 'You asked to check refunds too, because the difference changes sign.',
      },
    ],
  },
  'run-103': {
    doneWhen: IMPORT_DONE,
    outOfScope: IMPORT_SCOPE,
    changes: [
      {
        todo: IMPORT_STEPS,
        doneWhen: IMPORT_EMPTY_DONE,
        outOfScope: IMPORT_SCOPE,
        minutesAgo: 47,
        reason: 'The reviewer found that a row with an empty currency cell passed validation.',
      },
      {
        todo: IMPORT_STEPS,
        doneWhen: IMPORT_EMPTY_DONE,
        outOfScope: [...IMPORT_SCOPE, 'Listing every invalid row in the message.'],
        minutesAgo: 29,
        reason:
          'The reviewer asked to list every invalid row. That is out of scope: the task asks for the first row only, and the rest is filed as an issue.',
      },
    ],
  },
};

export function mockPlanOf(run: Run): RunPlan | null {
  const artifact = run.artifacts.find((file) => file.kind === 'plan');
  if (!artifact) return null;
  const history = PLAN_HISTORIES[run.id];
  const first = firstPlan(artifact, {
    doneWhen: history?.doneWhen ?? run.review.criteria.map((item) => item.text),
    outOfScope: history?.outOfScope ?? [],
    minutesAgo: run.updatedMinAgo + Math.round(run.elapsedSec / 60),
  });
  return (history?.changes ?? []).reduce((plan, change) => changePlan(plan, { ...change, by: "work agent" }), first);
}
