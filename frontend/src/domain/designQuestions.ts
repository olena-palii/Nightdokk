import { approvalRefusal, approveDesign, openQuestions, writeDesign, type Design, type DesignAnswer } from './designs';
import { currentVersion, sectionBody, textOf, writeSection } from './designText';
import { splitAnswers, withDraft } from './managers';

const ANSWERS_TITLE = '### Your answers';

export function draftDesignAnswer(design: Design, question: string, draft: string): Design {
  return { ...design, questions: withDraft(design.questions ?? [], question, draft) };
}

function textWith(design: Design, answers: readonly DesignAnswer[]): string {
  const text = textOf(design);
  const body = sectionBody(text, 'Design');
  const lines = answers.map(({ question, answer }) => `- ${question} ${answer.replaceAll('\n', ' ')}`).join('\n');
  const added = body.includes(ANSWERS_TITLE) ? `${body}\n${lines}` : `${body}\n\n${ANSWERS_TITLE}\n\n${lines}`;
  return writeSection(text, 'Design', added);
}

function approvedAndStarted(design: Design, at: string): Design {
  if (approvalRefusal(design) !== null) return design;
  const approved = approveDesign(design, currentVersion(design), at);
  if (approved.status !== 'design') return approved;
  const change = { at, from: approved.status, to: 'in_progress', by: 'Nightdokk', reason: 'Approved with your answers' } as const;
  return { ...approved, status: change.to, workedAt: at, history: [...approved.history, change] };
}

export function answerDesign(design: Design, at: string): Design {
  const { answers, open } = splitAnswers(openQuestions(design));
  if (answers.length === 0) return design;
  const given = answers.map(({ question, answer }) => {
    const askedBy = design.questions?.find((item) => item.question === question)?.askedBy ?? '';
    return { question, answer, askedBy, at };
  });
  const written = writeDesign(design, {
    text: textWith(design, given),
    author: design.versions[0]?.author ?? 'You',
    reason: given.length === 1 ? 'Your answer' : 'Your answers',
    at,
  });
  const next = { ...written, questions: open, answers: [...(design.answers ?? []), ...given] };
  return open.length > 0 ? next : approvedAndStarted(next, at);
}
