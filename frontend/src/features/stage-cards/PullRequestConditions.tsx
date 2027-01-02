import { Panel } from '@/ui';

const PULL_REQUEST_CONDITIONS = [
  { title: 'CI is green', note: 'The checks each project already has on GitHub.' },
  { title: 'No merge conflicts', note: 'When the main branch changed the same lines, an agent merges it and resolves the conflict.' },
  { title: 'No unresolved comments', note: 'An agent fixes or answers every open comment, yours included.' },
];

export function PullRequestConditions() {
  return (
    <Panel as="ul" aria-label="Pull request conditions" className="divide-y divide-divider">
      {PULL_REQUEST_CONDITIONS.map(({ title, note }) => (
        <li key={title} className="space-y-0.5 px-4 py-3">
          <p className="text-style-subheading">{title}</p>
          <p className="text-style-caption text-text-secondary">{note}</p>
        </li>
      ))}
    </Panel>
  );
}
