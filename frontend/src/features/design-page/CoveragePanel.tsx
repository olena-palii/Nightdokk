import type { Design } from '@/domain/designs';
import { coverageOf, withoutBullet } from '@/domain/designLines';
import { LinkedText } from '@/features/linked-text/LinkedText';
import { RecordLink } from '@/features/linked-text/RecordLink';
import { Part } from '@/features/page-part/Part';
import { Panel } from '@/ui';

export function CoveragePanel({ design }: { design: Design }) {
  const coverage = coverageOf(design);
  if (!coverage) return null;
  const { points, moved } = coverage;
  const open = points.filter(({ tickets }) => tickets.length === 0);
  return (
    <Panel padding="md" className="space-y-8">
      <Part title="Points without a task" note={`${String(points.length - open.length)} of ${String(points.length)} points have a task.`}>
        {open.length > 0 ? (
          <ul className="list-disc space-y-1 pl-5 text-style-body">
            {open.map(({ section, text }) => (
              <li key={`${section} ${text}`}>{withoutBullet(text)}</li>
            ))}
          </ul>
        ) : null}
      </Part>
      {moved.length > 0 ? (
        <Part title="Changed after the task was made" note="Check that these tasks still fit the design.">
          <ul className="list-disc space-y-1 pl-5 text-style-body">
            {moved.map(({ ticket, text, version, line, changedIn }) => (
              <li key={`${ticket} ${String(line)}`}>
                <LinkedText>{ticket}</LinkedText>:{' '}
                <RecordLink to={{ page: 'designs', designId: design.id, place: { version, lines: [line] } }}>
                  {withoutBullet(text)}
                </RecordLink>{' '}
                <span className="text-style-caption">Changed in version {changedIn}</span>
              </li>
            ))}
          </ul>
        </Part>
      ) : null}
    </Panel>
  );
}
