import { useState } from 'react';
import { ANY, nextChoice, type Choice } from '@/domain/skillExpectation';
import { Badge, Button, Input, cx, focusRing } from '@/ui';
import { ExpectationBadge } from './ExpectationBadge';
import { RuleRow } from './RuleRow';

interface ChoiceRowProps {
  label: string;
  options: readonly string[];
  choice: Choice;
  onChange: (choice: Choice) => void;
}

function ChoiceMark({ choice, option }: { choice: Choice; option: string }) {
  if (choice.expected.includes(option)) return <ExpectationBadge expected />;
  if (choice.notExpected.includes(option)) return <ExpectationBadge expected={false} />;
  return null;
}

function ChoiceList({ label, options, choice, onChange }: ChoiceRowProps) {
  const [search, setSearch] = useState('');
  const [ordered] = useState(() => {
    const chosen = [...choice.expected, ...choice.notExpected];
    return [...chosen, ...options.filter((option) => !chosen.includes(option))];
  });
  const found = ordered.filter((option) => option.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <>
      <Input
        type="search"
        aria-label={`Search ${label.toLowerCase()}`}
        placeholder={`Search ${label.toLowerCase()}`}
        className="w-full"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      <p className="text-style-caption">Click once for expected, twice for not expected.</p>
      <ul className="max-h-60 overflow-y-auto">
        {found.map((option) => (
          <li key={option}>
            <button
              type="button"
              className={cx(
                'flex min-h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-control px-2 py-1 text-left text-style-caption text-text hover:bg-hover',
                focusRing,
              )}
              onClick={() => onChange(nextChoice(choice, option))}>
              <span className="min-w-0 truncate">{option}</span>
              <ChoiceMark choice={choice} option={option} />
            </button>
          </li>
        ))}
      </ul>
      {found.length === 0 && <p className="text-style-caption">Nothing found.</p>}
      <Button size="sm" variant="secondary" onClick={() => onChange(ANY)}>
        All {label.toLowerCase()}
      </Button>
    </>
  );
}

export function ChoiceRow(props: ChoiceRowProps) {
  const { label, choice } = props;
  return (
    <RuleRow
      label={label}
      chosen={
        <>
          {choice.expected.length === 0 && <Badge>All {label.toLowerCase()}</Badge>}
          {choice.expected.map((name) => (
            <ExpectationBadge key={name} expected name={name} />
          ))}
          {choice.notExpected.map((name) => (
            <ExpectationBadge key={name} expected={false} name={name} />
          ))}
        </>
      }>
      <ChoiceList {...props} />
    </RuleRow>
  );
}
