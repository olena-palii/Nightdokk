import { cx } from '@/ui';

export interface ItemKeyProps {
  value: string;
  className?: string;
}

export function ItemKey({ value, className }: ItemKeyProps) {
  return <span className={cx('shrink-0 text-style-code whitespace-nowrap text-text-muted', className)}>{value}</span>;
}

export function KeyList({ label, keys, className }: { label: string; keys: readonly string[]; className?: string }) {
  if (keys.length === 0) return null;
  return (
    <p className={cx('text-style-caption', className)}>
      {label}{' '}
      {keys.map((key, index) => (
        <span key={key}>
          {index > 0 ? ', ' : null}
          <ItemKey value={key} />
        </span>
      ))}
    </p>
  );
}
