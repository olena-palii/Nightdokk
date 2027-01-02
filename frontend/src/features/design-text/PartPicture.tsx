import { Maximize2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { DesignPicture } from '@/domain/designText';
import { Button, cx, Dialog, Panel, SwipeCompare } from '@/ui';

interface ScreenProps {
  picture: DesignPicture;
  rows: DesignPicture['after'];
  framed?: boolean;
  aside?: ReactNode;
}

function isNew({ before }: DesignPicture, row: readonly string[]): boolean {
  return !before.some((old) => JSON.stringify(old) === JSON.stringify(row));
}

export function PictureScreen({ picture, rows, framed = false, aside }: ScreenProps) {
  const { title, columns } = picture;
  return (
    <div className="bg-surface-elevated p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="min-w-0 text-style-heading">{title}</p>
        {aside}
      </div>
      <table className="w-full table-fixed border-separate border-spacing-0 text-left text-style-caption">
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col" className="wrap-anywhere border-b border-divider px-1.5 py-1.5 font-medium">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const marked = framed && isNew(picture, row);
            return (
              <tr key={index} data-new={marked || undefined}>
                {row.map((cell, column) => (
                  <td
                    key={column}
                    className={cx(
                      'wrap-anywhere border-y-(length:--token-line-width-quote) border-transparent border-b-divider px-1.5 py-1 text-text',
                      marked &&
                        'border-y-attention! first:border-l-(length:--token-line-width-quote) first:border-l-attention last:border-r-(length:--token-line-width-quote) last:border-r-attention',
                    )}>
                    {marked && column === 0 ? <span className="sr-only">New: </span> : null}
                    {cell}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function BeforeAndAfter({
  label,
  before,
  after,
}: {
  label: string;
  before: { picture: DesignPicture; rows: DesignPicture['after'] };
  after: { picture: DesignPicture; rows: DesignPicture['after'] };
}) {
  return <SwipeCompare label={label} before={<PictureScreen {...before} />} after={<PictureScreen {...after} />} />;
}

export function PartPicture({ picture }: { picture: DesignPicture }) {
  const [open, setOpen] = useState(false);
  const { title, before, after } = picture;
  return (
    <figure className="my-4 max-w-xl">
      <Panel className="overflow-hidden" onClick={() => setOpen(true)}>
        <PictureScreen
          picture={picture}
          rows={after}
          framed
          aside={
            <Button variant="ghost" size="sm" aria-label={`Make the picture ${title} large`} onClick={() => setOpen(true)}>
              <Maximize2 size={16} aria-hidden />
            </Button>
          }
        />
      </Panel>
      <Dialog open={open} title={title} onClose={() => setOpen(false)} className="max-w-3xl">
        {before.length > 0 ? (
          <BeforeAndAfter label={`${title}, before and after`} before={{ picture, rows: before }} after={{ picture, rows: after }} />
        ) : (
          <PictureScreen picture={picture} rows={after} />
        )}
      </Dialog>
    </figure>
  );
}
