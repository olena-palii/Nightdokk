import type { Ticket } from '@/domain/types';
import { changedIn, lineAt, withoutBullet } from '@/domain/designLines';
import { useDesignsOfTask } from '@/features/design-parts/DesignLinks';
import { RecordLink } from '@/features/linked-text/RecordLink';

export function DesignPlaces({ ticket }: { ticket: Ticket }) {
  const places = useDesignsOfTask()(ticket).flatMap(({ design, place }) =>
    place ? place.lines.map((line) => ({ design, version: place.version, line })) : [],
  );
  if (places.length === 0) return null;
  return (
    <section aria-label="From the design" className="space-y-2">
      <h3 className="text-style-overline">From the design</h3>
      <ul className="space-y-2">
        {places.map(({ design, version, line }) => {
          const changed = changedIn(design, { version, line });
          return (
            <li key={`${design.id} ${String(line)}`}>
              <p className="text-style-body">{withoutBullet(lineAt(design, { version, line }))}</p>
              <p className="text-style-caption">
                <RecordLink to={{ page: 'designs', designId: design.id, place: { version, lines: [line] } }}>
                  {design.id}, version {version}, line {line}
                </RecordLink>
                {changed === null ? null : ` · Changed in version ${String(changed)}`}
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
