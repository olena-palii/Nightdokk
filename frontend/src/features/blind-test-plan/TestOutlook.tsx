import type { BlindVariantConfig } from '@/features/blind-test-data/blindTestTypes';
import { setupWeaknesses, tokenCeilingText } from './plan';

export function TestOutlook({ versions, rounds }: { versions: readonly BlindVariantConfig[]; rounds: number }) {
  const weaknesses = setupWeaknesses(versions, rounds);
  return (
    <div className="space-y-1.5 bg-surface-muted rounded-panel px-3.5 py-3 text-style-caption">
      <h2 className="text-style-label text-heading">What this test will tell you</h2>
      {weaknesses.length === 0 ? (
        <p className="text-text-secondary">No weak spots in this setup.</p>
      ) : (
        <ul className="list-disc space-y-1 pl-4 text-attention-text">
          {weaknesses.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      )}
      <p className="text-text-muted">{tokenCeilingText(versions, rounds)}</p>
    </div>
  );
}
