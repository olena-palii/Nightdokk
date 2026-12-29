import { MessageCircleQuestion } from 'lucide-react';
import type { ReactNode } from 'react';
import { Badge, cx, focusRing, Panel } from '@/ui';

interface QuestionOption {
  key: string;
  text: string;
}

interface Recommendation {
  option: string;
  by?: string;
  reason: string;
}

const OPTION_LINE_RE = /^(\[ \]\s+)?([A-F])\)\s+(.+)$/;

function parseQuestion(question: string) {
  const lines: string[] = [];
  const options: QuestionOption[] = [];
  let multiple = false;
  for (const rawLine of question.split('\n')) {
    const match = OPTION_LINE_RE.exec(rawLine.trim());
    if (match?.[2] && match[3]) {
      options.push({ key: match[2], text: match[3] });
      if (match[1]) multiple = true;
    } else {
      lines.push(rawLine);
    }
  }
  const paragraphs = lines
    .join('\n')
    .trim()
    .split(/\n\s*\n/);
  const prompt = paragraphs.pop();
  return { prompt, context: paragraphs.join('\n\n'), options, multiple };
}

function chosenKeys(draft: string): Set<string> {
  return new Set(
    draft
      .split('\n')
      .map((line) => /^([A-F])\)/.exec(line.trim())?.[1])
      .filter((key) => key !== undefined),
  );
}

function toggleOption(draft: string, value: string, key: string): string {
  const lines = draft.split('\n').filter((line) => line.trim() !== '');
  const kept = lines.filter((line) => !line.trim().startsWith(`${key})`));
  return (kept.length === lines.length ? [...lines, value] : kept).join('\n');
}

export function QuestionPrompt({
  targetId,
  question,
  promptId,
  draft,
  onSelect,
  recommended,
  note,
}: {
  targetId: string;
  question: string;
  promptId: string;
  draft: string;
  onSelect: (value: string) => void;
  recommended?: Recommendation;
  note?: ReactNode;
}) {
  const { prompt, context, options, multiple } = parseQuestion(question);
  const chosen = chosenKeys(draft);

  return (
    <div className="space-y-2">
      <Panel kind="question" className="px-3 py-2.5 [overflow-wrap:anywhere]">
        <h3 id={promptId} className="flex items-start gap-2 text-style-heading">
          <MessageCircleQuestion size={17} aria-hidden className="mt-0.5 shrink-0 text-attention-text" />
          <span className="whitespace-pre-line">{prompt}</span>
        </h3>
        {note || context ? (
          <p className="mt-1 max-w-[90ch] text-style-label whitespace-pre-line text-text-secondary">{note ?? context}</p>
        ) : null}
      </Panel>

      {options.length > 0 ? (
        <div className="grid gap-1.5" role="group" aria-label={`Quick options for ${targetId}`}>
          {multiple && <p className="text-style-caption">Choose any that apply.</p>}
          {options.map((option) => {
            const value = `${option.key}) ${option.text}`;
            const selected = multiple ? chosen.has(option.key) : draft.trimStart().startsWith(`${option.key})`);
            return (
              <button
                type="button"
                className={cx(
                  'flex cursor-pointer items-start gap-2 border rounded-control px-2 py-1.5 text-left text-style-label',
                  selected
                    ? 'border-highlight-border bg-highlight text-on-highlight'
                    : 'border-border bg-surface-elevated hover:border-highlight-border hover:bg-accent-soft',
                  focusRing,
                )}
                key={option.key}
                {...(multiple ? { role: 'checkbox', 'aria-checked': selected } : { 'aria-pressed': selected })}
                onClick={() => onSelect(multiple ? toggleOption(draft, value, option.key) : value)}>
                <span
                  className={cx(
                    'grid size-5 shrink-0 rounded-badge place-items-center text-style-code font-semibold',
                    selected ? 'bg-primary text-on-primary' : 'bg-surface-subtle text-text-secondary',
                  )}>
                  {option.key}
                </span>
                <span className="min-w-0 flex-1 self-center [overflow-wrap:anywhere]">
                  {option.text}
                  {recommended?.option === option.key ? (
                    <>
                      {' '}
                      <Badge tone="run">{recommended.by ? `${recommended.by} recommends` : 'Recommended'}</Badge>
                      <span className="mt-1 block text-style-caption">{recommended.reason}</span>
                    </>
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
