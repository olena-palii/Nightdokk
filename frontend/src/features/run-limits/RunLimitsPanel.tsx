import { useId } from 'react';
import { DEFAULT_RUN_LIMITS } from '@/domain/limits';
import type { RunLimits } from '@/domain/types';

import { Button, NumberField, Panel, formatNumber, useSaveNotice } from '@/ui';
import { useLimitsStore } from '@/store/limits';

interface LimitField {
  key: keyof RunLimits;
  label: string;
  hint: string;
  min: number;
  step: number;
  prefix?: string;
  suffix?: string;
  width: string;
}

const FIELDS: readonly LimitField[] = [
  {
    key: 'maxRounds',
    label: 'Rounds per run',
    hint: 'A round ends when a later stage sends the work back.',
    min: 1,
    step: 1,
    suffix: 'rounds',
    width: 'w-40',
  },
  {
    key: 'maxBudgetUsd',
    label: 'Budget per run',
    hint: 'For providers that report a price, such as Claude.',
    min: 0.5,
    step: 0.5,
    prefix: '$',
    width: 'w-40',
  },
  {
    key: 'maxTokens',
    label: 'Tokens per run',
    hint: 'For providers that report only tokens, such as Codex.',
    min: 10_000,
    step: 100_000,
    suffix: 'tokens',
    width: 'w-64',
  },
  {
    key: 'fallbackWaitMin',
    label: 'Wait before a fallback',
    hint: 'An agent waits for a limit that resets this soon. For a later or unknown reset, its fallback takes over.',
    min: 0,
    step: 5,
    suffix: 'min',
    width: 'w-40',
  },
];

const isDefault = (limits: RunLimits) => FIELDS.every(({ key }) => limits[key] === DEFAULT_RUN_LIMITS[key]);

const shownLimit = ({ key, prefix = '', suffix }: LimitField, limits: RunLimits) =>
  `${prefix}${formatNumber(limits[key], 2)}${suffix ? ` ${suffix}` : ''}`;

const DEFAULTS_TEXT = FIELDS.map((field) => shownLimit(field, DEFAULT_RUN_LIMITS)).join(', ');

export function RunLimitsPanel() {
  const { runLimits, setRunLimits } = useLimitsStore();
  const notifySaved = useSaveNotice();
  const id = useId();
  const headingId = `${id}-heading`;
  const before = runLimits;
  const undo = () => setRunLimits(before);
  const saveField = (field: LimitField, value: number) => {
    const next = { ...runLimits, [field.key]: value };
    setRunLimits(next);
    notifySaved({ key: `limits.${field.key}`, message: `${field.label} saved: ${shownLimit(field, next)}`, undo });
  };
  const reset = () => {
    setRunLimits(DEFAULT_RUN_LIMITS);
    notifySaved({ key: 'limits.reset', message: 'Run limits reset to defaults', undo });
  };
  return (
    <section aria-labelledby={headingId}>
      <Panel>
        <div className="border-b border-divider px-4 py-3">
          <h2 id={headingId} className="text-style-heading">
            Run limits
          </h2>
          <p className="text-style-caption mt-0.5">
            When a run reaches a limit, it stops and asks you whether to continue. New runs start with these limits; runs already going keep
            theirs. A typed value is saved when you press Enter or leave the field.
          </p>
        </div>
        <ul className="divide-y divide-divider">
          {FIELDS.map((field) => (
            <li key={field.key} className="flex flex-wrap items-center justify-between gap-4 px-4 py-3">
              <label htmlFor={`${id}-${field.key}`} className="min-w-0">
                <span className="block text-style-subheading">{field.label}</span>
                <span className="block text-style-caption text-text-muted">{field.hint}</span>
              </label>
              <NumberField
                id={`${id}-${field.key}`}
                label={field.label}
                min={field.min}
                step={field.step}
                prefix={field.prefix}
                suffix={field.suffix}
                value={runLimits[field.key]}
                className={field.width}
                onChange={(value) => saveField(field, value)}
              />
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-divider px-4 py-3">
          <p className="text-style-caption text-text-muted">Defaults: {DEFAULTS_TEXT}</p>
          <Button size="sm" disabled={isDefault(runLimits)} onClick={reset}>
            Reset to defaults
          </Button>
        </div>
      </Panel>
    </section>
  );
}
