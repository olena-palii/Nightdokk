import {
  approvalRefusal,
  approveDesign,
  isClosed,
  openQuestions,
  writeDesign,
  type Design,
  type DesignAnswer,
  type DesignQuestion,
} from './designs';
import type { DesignApprover } from './leadSetup';
import { changesToApprove, currentVersion, lastApproval, sectionBody, textOf, writeSection } from './designText';
import { splitAnswers, withDraft } from './managers';

const ANSWERS_TITLE = '### Your answers';

export function draftDesignAnswer(design: Design, question: string, draft: string): Design {
  return { ...design, questions: withDraft(design.questions ?? [], question, draft) };
}

function textWith(design: Design, answers: readonly Pick<DesignAnswer, 'question' | 'answer'>[], title = ANSWERS_TITLE): string {
  const text = textOf(design);
  const body = sectionBody(text, 'Design');
  const lines = answers.map(({ question, answer }) => `- ${question} ${answer.replaceAll('\n', ' ')}`).join('\n');
  const added = body.includes(title) ? `${body}\n${lines}` : `${body}\n\n${title}\n\n${lines}`;
  return writeSection(text, 'Design', added);
}

function started(design: Design, reason: string, at: string): Design {
  if (design.status !== 'design') return design;
  const change = { at, from: design.status, to: 'in_progress', by: 'Nightdokk', reason } as const;
  return { ...design, status: change.to, workedAt: at, history: [...design.history, change] };
}

function approvedAndStarted(design: Design, at: string): Design {
  if (approvalRefusal(design) !== null) return design;
  return started(approveDesign(design, currentVersion(design), at), 'Approved with your answers', at);
}

export function answerDesign(design: Design, approver: DesignApprover, at: string): Design {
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
  return open.length > 0 || approver === 'you' ? next : approvedAndStarted(next, at);
}

const CHOICES_TITLE = '### Choices of the lead';

function choiceOf({ options, recommended }: DesignQuestion): string {
  const letter = recommended ? recommended.option.charCodeAt(0) - 'A'.charCodeAt(0) : 0;
  return options[letter] ?? '';
}

function decidedByLead(design: Design, lead: string, at: string): Design {
  const asked = openQuestions(design);
  if (asked.length === 0) return design;
  const choices = asked.map((item) => ({ question: item.question, answer: choiceOf(item) }));
  const written = writeDesign(design, { text: textWith(design, choices, CHOICES_TITLE), author: lead, reason: 'Choices of the lead', at });
  return { ...written, questions: [] };
}

export function leadApproval(design: Design, approver: DesignApprover, lead: string, at: string): Design {
  if (approver === 'you' || isClosed(design) || design.status === 'idea') return design;
  if (approver === 'auto' && openQuestions(design).length > 0) return design;
  const decided = decidedByLead(design, lead, at);
  if (approvalRefusal(decided) !== null || (lastApproval(decided) && changesToApprove(decided).length === 0)) return design;
  const approved = approveDesign(decided, currentVersion(decided), at);
  const approvals = approved.approvals.map((item, index) => (index === approved.approvals.length - 1 ? { ...item, by: lead } : item));
  return started({ ...approved, approvals }, `Approved by ${lead}`, at);
}
