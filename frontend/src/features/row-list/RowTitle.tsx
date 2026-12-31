import { cx, focusRing } from '@/ui';

export function RowTitle({ title, onSelect }: { title: string; onSelect?: () => void }) {
  if (!onSelect) {
    return (
      <div title={title} className="run-row-title text-style-body text-heading">
        {title}
      </div>
    );
  }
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
