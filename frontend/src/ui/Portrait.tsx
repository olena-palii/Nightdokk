import { cx } from './cx';
import { emojiDrawing } from './emojiDrawing';

export function Portrait({ emoji, small = false }: { emoji: string; small?: boolean }) {
  const drawing = emojiDrawing(emoji);
  return (
    <span aria-hidden data-emoji={emoji} className={cx('@container grid shrink-0 place-items-center', small ? 'size-5' : 'size-8')}>
      {drawing ? (
        <img src={drawing} alt="" className={small ? 'size-4.5' : 'size-7'} />
      ) : (
        <span className="text-[clamp(0.75rem,78cqw,3rem)] leading-none">{emoji}</span>
      )}
    </span>
  );
}
