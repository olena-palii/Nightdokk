import { cx } from '@/ui';

export interface StackPart<Key extends string> {
  key: Key;
  label: string;
  className: string;
}

interface StackBarProps<Key extends string> {
  parts: readonly StackPart<Key>[];
  values: Readonly<Record<Key, number>>;
  label: string;
  width: number;
  className?: string;
}

export function StackBar<Key extends string>({ parts, values, label, width, className }: StackBarProps<Key>) {
  return (
    <div
      role="img"
      aria-label={label}
      className={cx('chart-stack flex bar-height-6 overflow-hidden', className)}
      style={{ width: `${String(width)}%` }}>
      {parts
        .filter(({ key }) => values[key] > 0)
        .map(({ key, className: look }) => (
          <div key={key} className={`grid place-items-center ${look}`} style={{ flexGrow: values[key] }}>
            <span className="bar-figure">{values[key]}</span>
          </div>
        ))}
    </div>
  );
}

export function StackLegend<Key extends string>({ parts }: { parts: readonly StackPart<Key>[] }) {
  return (
    <ul className="flex flex-wrap gap-3 text-style-caption">
      {parts.map(({ key, label, className }) => (
        <li key={key} className="flex items-center gap-1.5">
          <span className={`chart-swatch ${className}`} />
          {label}
        </li>
      ))}
    </ul>
  );
}
