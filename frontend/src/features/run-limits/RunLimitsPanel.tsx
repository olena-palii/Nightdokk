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
  suffix: string;
  width: string;
}

const FIELDS: readonly LimitField[] = [
  {
    key: 'maxRounds',
    label: 'Max rounds',
    hint: 'A round is the work, its checks and its review, once.',
    min: 1,
    step: 1,
    suffix: 'rounds',
    width: 'w-40',
  },
  {
    key: 'maxTokens',
    label: 'Max tokens',
    hint: 'What the AI read for the first time, and wrote. For every AI.',
    min: 10_000,
    step: 100_000,
    suffix: 'tokens',
    width: 'w-64',
  },
  {
    key: 'maxHours',
    label: 'Max time',
    hint: 'Only while agents work, not while the run waits.',
    min: 1,
    step: 1,
    suffix: 'hours',
    width: 'w-40',
  },
  {
    key: 'fallbackWaitMin',
    label: 'Wait before a fallback',
    hint: 'An agent waits for a limit that resets this soon. For a later or unknown reset, another model takes over.',
    min: 0,
    step: 5,
    suffix: 'min',
    width: 'w-40',
  },
];

const isDefault = (limits: RunLimits) => FIELDS.every(({ key }) => limits[key] === DEFAULT_RUN_LIMITS[key]);

const shownLimit = ({ key, suffix }: LimitField, limits: RunLimits) => `${formatNumber(limits[key], 2)} ${suffix}`;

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
