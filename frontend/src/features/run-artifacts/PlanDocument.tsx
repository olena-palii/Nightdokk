import { questionTitle } from '@/domain/planning';
import type { PlanAnswer, PlanArtifact } from '@/domain/types';

export function PlanAnswers({ answers }: { answers: readonly PlanAnswer[] }) {
  return (
    <dl aria-label="Planning decisions" className="space-y-3 text-style-body wrap-anywhere">
      {answers.map(({ question, answer }, index) => (
        <div key={index}>
          <dt className="text-style-caption text-text-muted">{questionTitle(question)}</dt>
          <dd className="whitespace-pre-wrap">{answer}</dd>
        </div>
      ))}
    </dl>
  );
}

export function PlanDocument({ plan }: { plan: PlanArtifact }) {
  return (
    <div className="space-y-4 text-style-body wrap-anywhere">
      <ol className="list-decimal space-y-2 pl-5 marker:text-text-muted">
        {plan.steps.map((step, index) => (
          <li key={index}>{step}</li>
        ))}
      </ol>
      {plan.answers.length > 0 && (
        <div className="border-t border-divider pt-3">
          <PlanAnswers answers={plan.answers} />
        </div>
      )}
    </div>
  );
}
