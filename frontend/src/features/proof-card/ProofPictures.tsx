import { useState } from 'react';
import type { ScreenKind } from '@/domain/types';
import { MockShot } from '@/features/mock-shot/MockShot';
import { cx, Dialog, focusRing, SwipeCompare, TableScroll } from '@/ui';

type Device = 'computer' | 'phone';

interface Pictures {
  title: string;
  screen: ScreenKind;
  added: boolean | undefined;
}

function Pair({ title, screen, added, device, scrolls }: Pictures & { device: Device; scrolls?: boolean }) {
  const shot = (final: boolean) => (
    <MockShot
      kind={screen}
      version={final ? 1 : 0}
      final={final}
      phone={device === 'phone'}
      label={`${title}, ${device}, ${final ? 'after' : 'before'}`}
    />
  );
  if (added) {
    return (
      <div className="space-y-2">
        <p className="text-style-caption">After</p>
        {shot(true)}
      </div>
    );
  }
  return <SwipeCompare label={`${title}, ${device}, before and after`} before={shot(false)} after={shot(true)} scrolls={scrolls} />;
}

function Opened(pictures: Pictures) {
  return (
    <div className="flex flex-col gap-4">
      <section aria-label="Computer" className="space-y-1.5">
        <h3 className="text-style-label">Computer</h3>
        <TableScroll label="Computer comparison">
          <div className="max-sm:w-xl">
            <Pair {...pictures} device="computer" scrolls />
          </div>
        </TableScroll>
      </section>
      <section aria-label="Phone" className="mx-auto w-full max-w-64 space-y-1.5 max-sm:order-first">
        <h3 className="text-style-label">Phone</h3>
        <Pair {...pictures} device="phone" />
      </section>
    </div>
  );
}

export function ProofPictures(pictures: Pictures) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cx(
          'touch-target cursor-pointer rounded-control text-style-body underline decoration-border-strong underline-offset-3 hover:decoration-current',
          focusRing,
        )}>
        Computer and phone
      </button>
      <div role="group" aria-label="Computer" className="max-w-2xl max-sm:hidden">
        <Pair {...pictures} device="computer" />
      </div>
      <div role="group" aria-label="Phone" className="max-w-64 sm:hidden">
        <Pair {...pictures} device="phone" />
      </div>
      <Dialog open={open} title={pictures.title} onClose={() => setOpen(false)} className="max-w-3xl">
        <Opened {...pictures} />
      </Dialog>
    </div>
  );
}
