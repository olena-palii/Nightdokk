import { useId, type ReactNode } from 'react';
import { questionText, type OpenQuestion } from '@/domain/managers';
import { AutoGrowTextArea } from '@/ui';
import { DictationButton, appendDictation } from '@/ui/Dictation';
import { QuestionPrompt } from './QuestionPrompt';

export function QuestionForm({ item, note, onDraft }: { item: OpenQuestion; note: ReactNode; onDraft: (draft: string) => void }) {
  const promptId = useId();
  const { question, recommended, draft = '' } = item;
  return (
    <li className="space-y-2">
      <QuestionPrompt
        targetId={question}
        question={questionText(item)}
        promptId={promptId}
        draft={draft}
        onSelect={onDraft}
        note={note}
        recommended={recommended}
      />
      <div className="flex items-center gap-2">
        <AutoGrowTextArea
          aria-label={`Answer to: ${question}`}
          rows={1}
          placeholder="Choose an answer or write your own…"
          value={draft}
          onChange={(event) => onDraft(event.target.value)}
          className="min-w-0 flex-1"
        />
        <DictationButton onText={(text) => onDraft(appendDictation(draft, text))} />
      </div>
    </li>
  );
}
