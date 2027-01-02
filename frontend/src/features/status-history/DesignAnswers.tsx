import type { Design } from '@/domain/designs';
import { momentLabel } from '@/features/design-parts/labels';
import { useManagersStore } from '@/store/managers';

export function DesignAnswers({ answers }: { answers: NonNullable<Design['answers']> }) {
  const { managers, leads } = useManagersStore();
  return (
    <ol aria-label="Your answers" className="divide-y divide-divider border-b border-divider">
      {[...answers].reverse().map(({ question, answer, askedBy, at }) => (
        <li key={question} className="space-y-1 py-2.5 first:pt-0 wrap-anywhere">
          <p className="text-style-body">{question}</p>
          <p className="text-style-body text-heading">{answer}</p>
          <p className="text-style-caption">
            Asked by {[...managers, ...leads].find(({ id }) => id === askedBy)?.name ?? askedBy} ·{' '}
            <time dateTime={at.replace(' ', 'T')}>{momentLabel(at)}</time>
          </p>
        </li>
      ))}
    </ol>
  );
}
