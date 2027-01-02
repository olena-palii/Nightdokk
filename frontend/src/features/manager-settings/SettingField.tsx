import type { ActionRule, ManagerSettings, RunQuestionRule } from '@/domain/managers';
import { skills } from '@/features/definition-texts/definitions';
import { NumberField, Select, type SelectOption } from '@/ui';

const RUN_QUESTION_OPTIONS: readonly SelectOption<RunQuestionRule>[] = [
  { value: 'answer', label: 'Answers when it knows the answer' },
  { value: 'leave', label: 'Leaves it to you' },
];
const ACTION_OPTIONS: readonly SelectOption<ActionRule>[] = [
  { value: 'itself', label: 'Does it itself' },
  { value: 'asks', label: 'Asks you first' },
];
const SKILL_OPTIONS: readonly SelectOption<string>[] = [
  { value: '', label: 'No skill' },
  ...Object.keys(skills)
    .sort()
    .map((name) => ({ value: name, label: name })),
];

type Change = (patch: Partial<ManagerSettings>) => void;

export const MAX_RUNS = 'Most runs at once';
export const RUN_ASKS = 'When a run asks';

export function MaxRunsField({ value, onChange }: { value: number; onChange: Change }) {
  return (
    <div className="w-32">
      <NumberField label={MAX_RUNS} aria-label={MAX_RUNS} value={value} min={1} max={20} onChange={(maxRuns) => onChange({ maxRuns })} />
    </div>
  );
}

export function RunAsksField({ value, onChange }: { value: RunQuestionRule; onChange: Change }) {
  return (
    <Select aria-label={RUN_ASKS} value={value} options={RUN_QUESTION_OPTIONS} onChange={(whenRunAsks) => onChange({ whenRunAsks })} />
  );
}

export function ActionRuleField({ what, value, onChange }: { what: string; value: ActionRule; onChange: (rule: ActionRule) => void }) {
  return <Select aria-label={what} value={value} options={ACTION_OPTIONS} onChange={onChange} />;
}

export function SkillField({ label, value, onChange }: { label: string; value: string | null; onChange: (skill: string | null) => void }) {
  return <Select aria-label={label} value={value ?? ''} options={SKILL_OPTIONS} onChange={(skill) => onChange(skill || null)} />;
}
