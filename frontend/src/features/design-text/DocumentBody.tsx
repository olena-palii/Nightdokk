import { useCallback } from 'react';
import type { DesignPictures } from '@/domain/designText';
import { LinkedMarkdown } from '@/features/linked-text/LinkedMarkdown';
import { useReference } from '@/features/linked-text/LinkedText';
import { PartPicture } from './PartPicture';

export function DocumentBody({ pictures, marked, children }: { pictures: DesignPictures; marked?: readonly string[]; children: string }) {
  const routeOf = useReference();
  const renderPicture = useCallback(
    (name: string) => {
      const picture = Object.hasOwn(pictures, name) ? pictures[name] : undefined;
      return picture ? <PartPicture picture={picture} /> : null;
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
