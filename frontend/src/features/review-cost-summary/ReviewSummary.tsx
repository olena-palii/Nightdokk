import { RECENT_DAYS, type PullRequestReview } from '@/domain/reviewCost';
import {
  busiestReviewer,
  FEW_REVIEWS,
  reviewFindings,
  type FindingGroup,
  type FindingTopic,
  type ReviewFinding,
} from '@/domain/reviewFindings';
import { SIZES } from '@/features/review-cost-parts/groups';
import { formatAmount, reviewerName } from '@/features/review-cost-parts/reviewers';
import { cx, InfoHint, Panel } from '@/ui';

const NAMES: Record<FindingGroup, string> = {
  helium: reviewerName('helium'),
  astra: reviewerName('astra'),
  small: SIZES.small.name,
  medium: SIZES.medium.name,
  large: SIZES.large.name,
  docs: 'Docs',
  backend: 'Backend',
  ui: 'UI',
  data: 'Data',
  infra: 'Infra',
};

const WORDS: Record<FindingTopic, { question: string; same: string; unit: string; noun: string }> = {
  model: { question: 'Most expensive review per model', same: 'Models cost about the same', unit: 'tokens per review', noun: '' },
  'size-line': {
    question: 'Most expensive size per line',
    same: 'Sizes cost about the same',
    unit: 'tokens per line',
    noun: ' PRs',
  },
  'size-review': {
    question: 'Most expensive size per review',
    same: 'Sizes cost about the same',
    unit: 'tokens per review',
    noun: ' PRs',
  },
  'size-reviews': {
    question: 'Number of reviews per PR size',
    same: 'Sizes are reviewed equally often',
    unit: 'reviews per PR on average',
    noun: ' PRs',
  },
  area: { question: 'Most expensive PR per area', same: 'Areas cost about the same', unit: 'tokens per PR', noun: '' },
};

function fullName(group: FindingGroup): string {
  if (group in SIZES) return `${group} PRs`;
  return group === 'helium' || group === 'astra' ? NAMES[group] : `${NAMES[group]} area`;
}

const amount = (topic: FindingTopic, value: number) => (topic === 'size-reviews' ? value.toFixed(1) : formatAmount(value));

function FindingCard({ finding: { topic, ranked, times, clear } }: { finding: ReviewFinding }) {
  const { question, same, unit, noun } = WORDS[topic];
  const [most, least] = [ranked[0], ranked.at(-1)];
  if (!most || !least) return null;
  return (
    <Panel as="li" padding="sm" aria-label={question} className="row-span-3 grid min-w-0 grid-rows-subgrid gap-y-2">
      <h3 className="text-style-overline">{question}</h3>
      <div>
        <p className="text-style-title">{clear ? `${NAMES[most.group]}${noun}` : same}</p>
        <p className="text-style-caption tabular-nums">
          <b className="text-heading">{amount(topic, most.value)}</b> {unit}
        </p>
        {clear && <p className="text-style-caption tabular-nums">{`×${times.toFixed(1)} vs ${NAMES[least.group]}`}</p>}
      </div>
      <ol className="space-y-1 border-t border-divider pt-2">
        {ranked.map(({ group, value }) => (
          <li key={group} className="grid grid-cols-[minmax(0,5.5rem)_minmax(0,1fr)_3rem] items-center gap-2 text-style-caption">
            <span className="truncate" title={NAMES[group]}>
              {NAMES[group]}
            </span>
            <span aria-hidden className="chart-stack bar-height-2 overflow-hidden">
              <span
                className={cx('block h-full', clear && group === most.group ? 'chart-lead' : 'chart-rest')}
                style={{ width: `${String((100 * value) / most.value)}%` }}
              />
            </span>
            <span className="text-right tabular-nums">{amount(topic, value)}</span>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

export function ReviewSummary({ reviews }: { reviews: readonly PullRequestReview[] }) {
  const findings = reviewFindings(reviews);
  if (findings.length === 0) return null;
  const few = [...new Set(findings.flatMap((finding) => finding.few))];
  const model = reviewerName(busiestReviewer(reviews));
  return (
    <Panel as="section" aria-label="What the reviews show" padding="md" className="min-w-0 space-y-3">
      <div className="flex items-center gap-1">
        <h2 className="text-style-heading">What the reviews show</h2>
        <InfoHint label="How these findings are counted">
          <p>The cost of a size is that of {model}, the model with the most reviews. The other findings count all models.</p>
          <p>A pull request with several areas counts in each of them, with all its reviews.</p>
          <p>Groups with fewer than {FEW_REVIEWS} reviews are named above the cards, because one more review can change their place.</p>
        </InfoHint>
      </div>
      <p className="text-style-caption">
        The last {RECENT_DAYS} days, by tokens.
        {few.length > 0 && ` Fewer than ${String(FEW_REVIEWS)} reviews so far: ${few.map(fullName).join(', ')}.`}
      </p>
      <ul className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,13.75rem),1fr))]">
        {findings.map((finding) => (
          <FindingCard key={finding.topic} finding={finding} />
        ))}
      </ul>
    </Panel>
  );
}
