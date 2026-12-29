import { cx } from './cx';

export function Portrait({ emoji, small = false }: { emoji: string; small?: boolean }) {
  return (
    <span aria-hidden data-emoji={emoji} className={cx('@container grid shrink-0 place-items-center', small ? 'size-5' : 'size-8')}>
      <span className="text-[clamp(0.75rem,78cqw,3rem)] leading-none">{emoji}</span>
    </span>
  );
}
