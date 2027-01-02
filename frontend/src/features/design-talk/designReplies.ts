import { partsRefusal } from '@/domain/designParts';
import {
  moveRefusal,
  ownDecisions,
  reopenStatus,
  type Design,
  type DesignStatus,
  openQuestions as questionsForYou,
} from '@/domain/designs';
import { criteriaOf, sectionBody, sectionsOf, textOf, writeSection, type DesignSection, type DesignVersion } from '@/domain/designText';
import type { Run } from '@/domain/types';
import { firstReply, mentions, readPrompt, type Prompt } from '@/features/manager-chat/replyRules';

export interface TalkContext {
  design: Design;
  manager: string;
  lastReply: string | undefined;
  runs: readonly Run[];
  write: (version: Omit<DesignVersion, 'at'>) => void;
  moveTo: (status: DesignStatus, text?: string) => void;
}

interface Question {
  section: DesignSection;
  ask: string;
}

const QUESTIONS: readonly Question[] = [
  { section: 'Goal', ask: 'What should be different for you when this is done?' },
  { section: 'Design', ask: 'What do you see and do, step by step?' },
  { section: 'Done when', ask: 'How will we know that it works? Name what I should prove to you.' },
  { section: 'Out of scope', ask: 'What should we leave out for now?' },
];

const HINTS: readonly (readonly [DesignSection, readonly string[]])[] = [
  ['Out of scope', ['out of scope', 'leave out', 'not now', 'поза межами', 'поки не', 'не роби']],
  ['Accepted limits', ['limit', 'it is fine if', 'accept that', 'обмежен', 'нормально, якщо', 'не страшно']],
  ['Guarantees', ['never', 'always', 'guarantee', 'ніколи', 'завжди', 'гарант']],
  ['Done when', ['prove', 'check that', 'make sure', 'доказ', 'доведи', 'перевір']],
  ['Goal', ['goal', 'мета', 'мету', 'ціль']],
];
const NOT_NEEDED = [
  'cancel it',
  'cancel this',
  'cancel the design',
  'cancel the idea',
  'we do not need it',
  "we don't need it",
  'скасуй',
  'скасувати цю ідею',
  'скасувати цей дизайн',
  'скасуємо',
  'нам це не треба',
  'нам це не потрібно',
];
const KEEP = ['keep it', 'keep going', 'не скасовуй', 'лиши', 'залиш'];
const START = ['start work', 'start the work', 'починай', 'починаємо', 'розпочни', 'запускай'];
const FINISH = ['it is done', 'it is finished', 'implemented', 'все готово', 'це готово', 'закривай', 'завершуй'];
const REOPEN = ['reopen', 'forgot', 'bring it back', 'поверни', 'повернути', 'забули', 'відкрий'];

const ASK_WHY = 'All right. Why do we not need it? I will write the reason on the page and close it.';

export const waitsForReason = (lastReply: string | undefined) => lastReply === ASK_WHY;

function isAnswered(design: Design, section: DesignSection): boolean {
  const text = textOf(design);
  if (section === 'Done when') return criteriaOf(text).length > 0;
  return sectionBody(text, section) !== '' && (section !== 'Design' || hasLook(design));
}

const openQuestions = (design: Design) => QUESTIONS.filter(({ section }) => !isAnswered(design, section));

function hasLook({ status, versions }: Design): boolean {
  const written = sectionsOf(versions[0]?.text ?? '').some(({ title, body }) => title === 'Design' && body !== '');
  return written || status !== 'idea' || versions.some(({ reason }) => reason === reasonFor('Design'));
}

function reasonFor(section: DesignSection): string {
  return `Your answer about: ${section}`;
}

export function greeting(design: Design): string {
  const [idea, ...later] = design.versions;
  const asks = idea?.reason === 'The idea' && (design.status === 'idea' || later.length > 0);
  const [first] = asks ? openQuestions({ ...design, status: 'idea', versions: [idea] }) : [];
  return first
    ? `I read your idea. I will ask a few questions, write the design from your answers and show it to you. ${first.ask}`
    : `We talk about “${design.title}” here. Tell me what to change, and I will write it into the design.`;
}

const GIVEN_ANSWERS = /^(?=### (?:Your answers|Choices of the lead)$)/m;

const asList = (text: string) =>
  text
    .split('\n')
    .map((line) => line.replace(/^\s*[-*]\s+/, '').trim())
    .filter(Boolean)
    .map((line) => `- ${line}`)
    .join('\n');

function withAnswer(text: string, section: DesignSection, answer: string): string {
  if (section === 'Goal') return writeSection(text, section, answer);
  const prepared = writeSection(text, 'Goal', sectionBody(text, 'Goal'));
  const before = sectionBody(prepared, section);
  if (section !== 'Design') return writeSection(prepared, section, `${before}\n${asList(answer)}`);
  const [own = '', ...given] = before.split(GIVEN_ANSWERS);
  return writeSection(prepared, section, [`${own.trim()}\n\n${answer}`, ...given].join('\n\n').trim());
}

export const reopenedReply = ({ id }: Design) => `I reopened ${id}. What should I change?`;

function wordlessReply({ text }: Prompt, { design, lastReply }: TalkContext): string | null {
  if (/[\p{L}\p{N}]/u.test(text)) return null;
  if (waitsForReason(lastReply)) return ASK_WHY;
  const [next] = design.status === 'idea' ? openQuestions(design) : [];
  return `I can read only words here, so I changed nothing. ${next ? next.ask : 'What should I change?'}`;
}

function reopenReply(prompt: Prompt, { design, moveTo }: TalkContext): string | null {
  const status = reopenStatus(design);
  if (!status) return null;
  if (!mentions(prompt, ...REOPEN)) return `${design.id} is closed, so I do not change its text. Should I reopen it?`;
  moveTo(status);
  return reopenedReply(design);
}

function cancelReply(prompt: Prompt, { design, lastReply, moveTo }: TalkContext): string | null {
  if (!waitsForReason(lastReply)) return mentions(prompt, ...NOT_NEEDED) ? ASK_WHY : null;
  if (mentions(prompt, ...KEEP)) {
    const [next] = openQuestions(design);
    return `Good, ${design.id} stays. ${design.status === 'idea' && next ? next.ask : 'What should I change?'}`;
  }
  moveTo('cancelled', prompt.text);
  return `I cancelled ${design.id}. The reason is on its page.`;
}

function startReply(prompt: Prompt, { design, moveTo }: TalkContext): string | null {
  if (design.status !== 'design' || !mentions(prompt, ...START)) return null;
  if (questionsForYou(design).length > 0) return `I did not start ${design.id}. Answer its questions first.`;
  moveTo('in_progress');
  return `I started the work on ${design.id}.`;
}

function answerReply(prompt: Prompt, context: TalkContext): string | null {
  const { design, manager, write, moveTo } = context;
  if (design.status !== 'idea') return null;
  const [asked, next] = openQuestions(design);
  if (!asked) {
    moveTo('design');
    return startReply(prompt, { ...context, design: { ...design, status: 'design' } });
  }
  write({ text: withAnswer(textOf(design), asked.section, prompt.text), author: manager, reason: reasonFor(asked.section) });
  if (next) return `I wrote that down. ${next.ask}`;
  moveTo('design');
  return `I have what I need, so ${design.id} is a design now. Read it when it suits you, and tell me what to change.`;
}

function finishReply(prompt: Prompt, { design, moveTo, runs }: TalkContext): string | null {
  if (design.status !== 'in_progress' || !mentions(prompt, ...FINISH)) return null;
  const refusal = moveRefusal(design, 'implemented', runs);
  if (refusal) return `Not yet. ${refusal}`;
  moveTo('implemented', ownDecisions(design));
  return `${design.id} is implemented. If we forgot something, tell me and I will reopen it.`;
}

function changeReply(prompt: Prompt, { design, manager, write }: TalkContext): string {
  const [section] = HINTS.find(([, words]) => mentions(prompt, ...words)) ?? ['Design' as const];
  const text = withAnswer(textOf(design), section, prompt.text);
  const refusal = partsRefusal(text, textOf(design));
  if (refusal) return `I did not write that. ${refusal} Tell me in fewer words.`;
  write({ text, author: manager, reason: prompt.text });
  return `I wrote that into ${section}. Look at the change, and tell me if I understood you wrong.`;
}

export function designReply(prompt: string, context: TalkContext): string {
  const read = readPrompt(prompt);
  return firstReply(read, context, [wordlessReply, reopenReply, cancelReply, answerReply, startReply, finishReply], (talk) =>
    changeReply(read, talk),
  );
}
