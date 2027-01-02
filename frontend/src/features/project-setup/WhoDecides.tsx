import type { Decider } from '@/domain/projectSetup';
import { ChoiceChips } from '@/features/review-cost-parts/ChoiceChips';
import { Card } from './Card';

const TITLE = 'Who decides';

const DECIDERS: readonly { value: Decider; label: string }[] = [
  { value: 'you', label: 'Always you' },
  { value: 'auto', label: 'Auto' },
  { value: 'agents', label: 'Always the agents' },
];

const LEFT_TO_YOU = [
  'It cannot be undone, or data may be lost.',
  'It is about security or money.',
  'You did not ask for it, and it changes what you see or can do.',
  'Something you asked for is missing or was not checked.',
  'The agents are not sure, or do not agree.',
];

function Meaning({ value }: { value: Decider }) {
  if (value === 'you') return <p className="text-style-body">Everything waits for you.</p>;
  if (value === 'agents') return <p className="text-style-body">The lead and the managers decide everything.</p>;
  return (
    <div className="space-y-1.5 text-style-body">
      <p className="text-style-subheading">Auto leaves it to you when:</p>
      <ul className="list-disc space-y-1.5 pl-5">
        {LEFT_TO_YOU.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
    </div>
  );
}

export function WhoDecides({ value, onChange }: { value: Decider; onChange: (value: Decider) => void }) {
  return (
    <Card title={TITLE}>
      <ChoiceChips label={TITLE} options={DECIDERS} value={value} onChange={onChange} />
      <p className="text-style-caption">Counts for designs, finished runs and rollbacks.</p>
      <Meaning value={value} />
    </Card>
  );
}
