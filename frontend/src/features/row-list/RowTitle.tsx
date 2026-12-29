import { cx, focusRing } from '@/ui';

export function RowTitle({ title, onSelect }: { title: string; onSelect: () => void }) {
  return (
    <button
      type="button"
      title={title}
      className={cx('run-row-title text-style-body text-heading', focusRing)}
      onClick={(event) => {
        event.stopPropagation();
        onSelect();
      }}>
      {title}
    </button>
  );
}
