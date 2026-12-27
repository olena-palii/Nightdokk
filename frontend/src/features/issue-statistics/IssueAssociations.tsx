import { ArrowRight } from 'lucide-react';
import { formatRoute } from '@/domain/route';
import { CodeTag, cx, focusRing, Panel } from '@/ui';
import { DefinitionLink } from '@/features/definition-link/DefinitionLink';
import type { Usage } from '@/domain/usage';
import { skillNames } from '@/features/usage-comparison/usage';
import { hasEnoughEvidence, MIN_TAGGED_RUNS } from '@/domain/issueEvidence';
import { IssueRateComparison } from './IssueRateComparison';
import {
  formatRate,
  issueAssociations,
  rateDifference,
  uniqueRuns,
  type DefinitionUsage,
  type IssueAssociation,
} from '@/domain/usageMetrics';

function sentence(name: string | null, { tag, included, excluded }: IssueAssociation): string {
  const who = name ? `Runs with ${name}` : 'Runs with all selected';
  const direction = included.rate > excluded.rate ? 'more' : 'less';
  return `${who} get ${tag} issues ${direction} often: ${formatRate(included.rate)} against ${formatRate(excluded.rate)}.`;
}

export function IssueAssociations({
  usage,
  rows,
  definitions,
  together,
}: {
  usage: Usage[];
  rows: Usage[];
  definitions: DefinitionUsage[];
  together: boolean;
}) {
  const runs = uniqueRuns(usage);
  const names = together ? [null] : definitions.map(({ name }) => name);
  const ranked = names
    .flatMap((name) => {
      const included = new Set(rows.filter((row) => !name || row.name === name).map((row) => row.runId));
      return issueAssociations(runs, included).map((association) => ({ name, association }));
    })
    .sort((a, b) => rateDifference(b.association) - rateDifference(a.association));
  const strong = ranked.filter(({ association }) => hasEnoughEvidence(association));
  const weak = ranked.filter(({ association }) => !hasEnoughEvidence(association));

  function cards(entries: typeof ranked) {
    return (
      <ul className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,18rem),1fr))]">
        {entries.map(({ name, association }) => (
          <Panel as="li" padding="sm" key={JSON.stringify([name, association.tag])} className="space-y-3 bg-surface-muted">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CodeTag>{association.tag}</CodeTag>
              <span className="text-style-caption">
                {name ? (
                  <>
                    {skillNames.includes(name) ? 'Skill' : 'Agent'} · <DefinitionLink name={name} />
                  </>
                ) : (
                  'Selected combination'
                )}
              </span>
            </div>
            <p className="text-style-label text-heading">{sentence(name, association)}</p>
            <IssueRateComparison association={association} name={name} />
            <a
              className={cx('inline-flex items-center gap-1 text-style-label hover:underline', focusRing)}
              href={formatRoute({ page: 'issues', tab: 'issues', tag: association.tag })}>
              View {association.tag} issues <ArrowRight size={13} aria-hidden />
            </a>
          </Panel>
        ))}
      </ul>
    );
  }

  const only = names.length === 1 ? names[0] : null;

  return (
    <Panel padding="md" className="space-y-3">
      <div>
        <h3 className="text-style-heading">{only ? `Which issues come with ${only}?` : 'Which issues come with which agent or skill?'}</h3>
        <p className="mt-1 text-style-caption">
          Does a tag turn up more often in the runs that used a definition than in the runs that did not? Only differences seen in at least{' '}
          {MIN_TAGGED_RUNS} tagged runs are shown, largest gap first.
        </p>
      </div>
      {strong.length > 0 ? (
        cards(strong.slice(0, 3))
      ) : (
        <Panel as="p" padding="sm" className="bg-surface-muted text-style-label">
          {ranked.length > 0
            ? `No tag is tied to these definitions yet. Each of the ${String(weak.length)} differences found rests on one or two tagged runs, which is too few to tell a pattern from chance.`
            : 'A comparison needs tagged issues and runs in both groups.'}
        </Panel>
      )}
      {strong.length > 3 && (
        <details>
          <summary className="mb-3 cursor-pointer text-style-label">
            {strong.length - 3} more {strong.length === 4 ? 'comparison' : 'comparisons'}
          </summary>
          {cards(strong.slice(3))}
        </details>
      )}
      {weak.length > 0 && (
        <details>
          <summary className="mb-3 cursor-pointer text-style-caption">
            Show the {weak.length} {weak.length === 1 ? 'difference' : 'differences'} that rest on too few runs
          </summary>
          {cards(weak)}
        </details>
      )}
    </Panel>
  );
}
