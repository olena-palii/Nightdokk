import { useCallback } from 'react';
import type { Design } from '@/domain/designs';
import { LinkedMarkdown } from '@/features/linked-text/LinkedMarkdown';
import { useReference } from '@/features/linked-text/LinkedText';
import { Evidence } from '@/features/proof-card/Evidence';

export function DocumentBody({ design, marked, children }: { design: Design; marked?: readonly string[]; children: string }) {
  const routeOf = useReference();
  const { pictures } = design;
  const renderPicture = useCallback(
    (name: string) => {
      const picture = Object.hasOwn(pictures, name) ? pictures[name] : undefined;
      return picture ? (
        <div className="my-4">
          <Evidence evidence={picture} />
        </div>
      ) : null;
    },
    [pictures],
  );
  return (
    <div className="text-style-body">
      <LinkedMarkdown routeOf={routeOf} marked={marked} renderPicture={renderPicture}>
        {children}
      </LinkedMarkdown>
    </div>
  );
}
