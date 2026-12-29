import { useRef, useState } from 'react';
import { findEmojis, typedEmoji } from '@/domain/emojis';
import { Input, Popover, Portrait, cx, focusRing } from '@/ui';

const CELL = 'emoji-cell touch-target grid size-9 cursor-pointer place-items-center rounded-control hover:bg-hover';

function EmojiButton({ emoji, words, onPick }: { emoji: string; words: string; onPick: (emoji: string) => void }) {
  return (
    <button type="button" aria-label={words} title={words} onClick={() => onPick(emoji)} className={cx(CELL, focusRing)}>
      <Portrait emoji={emoji} />
    </button>
  );
}

function EmojiList({ query, onPick }: { query: string; onPick: (emoji: string) => void }) {
  const typed = typedEmoji(query);
  if (typed) return <EmojiButton emoji={typed} words={`Use ${typed}`} onPick={onPick} />;
  const groups = findEmojis(query);
  if (groups.length === 0) return <p className="text-style-caption">Nothing found. You can type any emoji from your keyboard.</p>;
  return groups.map(({ title, emojis }) => (
    <section key={title} aria-label={title} className="space-y-1">
      <h3 className="text-style-caption">{title}</h3>
      <div className="flex flex-wrap gap-1">
        {emojis.map((item) => (
          <EmojiButton key={item.emoji} {...item} onPick={onPick} />
        ))}
      </div>
    </section>
  ));
}

export function EmojiPicker({ label, value, onChange }: { label: string; value: string; onChange: (emoji: string) => void }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const close = () => {
    setOpen(false);
    setQuery('');
  };
  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
        className={cx('touch-target flex shrink-0 cursor-pointer items-center justify-center rounded-control hover:bg-hover', focusRing)}>
        <Portrait emoji={value} />
      </button>
      <Popover
        open={open}
        anchor={trigger}
        onClose={close}
        role="dialog"
        aria-label="Choose an emoji"
        className="w-80 max-w-full space-y-3 p-3">
        <Input
          type="search"
          aria-label="Search emojis"
          placeholder="Search, or type any emoji"
          className="w-full"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <EmojiList
          query={query}
          onPick={(emoji) => {
            onChange(emoji);
            close();
          }}
        />
      </Popover>
    </>
  );
}
