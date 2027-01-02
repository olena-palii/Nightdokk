import { partsRefusal } from '@/domain/designParts';
import type { Design } from '@/domain/designs';
import { criteriaOf, sectionBody, sectionsOf, textOf, writeSection, type DesignSection, type DesignVersion } from '@/domain/designText';
import { firstReply, mentions, readPrompt, type Prompt } from '@/features/manager-chat/replyRules';

export interface TalkContext {
  design: Design;
  manager: string;
  finished: boolean;
  write: (version: Omit<DesignVersion, 'at'>) => void;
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
const STORY_STEPS = [
  'cancel it',
  'cancel this',
  'cancel the design',
  'cancel the idea',
  'we do not need it',
  "we don't need it",
  'start work',
  'start the work',
  'it is done',
  'it is finished',
  'скасуй',
  'скасувати цю ідею',
  'скасувати цей дизайн',
  'нам це не треба',
  'нам це не потрібно',
  'починай',
  'все готово',
  'це готово',
];

function isAnswered(design: Design, section: DesignSection): boolean {
  const text = textOf(design);
  if (section === 'Done when') return criteriaOf(text).length > 0;
  return sectionBody(text, section) !== '' && (section !== 'Design' || hasLook(design));
}

const openQuestions = (design: Design) => QUESTIONS.filter(({ section }) => !isAnswered(design, section));

function hasLook({ versions }: Design): boolean {
  const written = sectionsOf(versions[0]?.text ?? '').some(({ title, body }) => title === 'Design' && body !== '');
  return written || versions.some(({ reason }) => reason === reasonFor('Design'));
}

const startedAsIdea = ({ versions }: Design) => versions[0]?.reason === 'The idea';

const isIdea = (design: Design) => startedAsIdea(design) && design.approvals.length === 0 && openQuestions(design).length > 0;

function reasonFor(section: DesignSection): string {
  return `Your answer about: ${section}`;
}

export function greeting(design: Design, finished: boolean): string {
  if (finished) return `The story is done, so “${design.title}” does not change any more.`;
  const [idea] = design.versions;
  const [first] = idea && startedAsIdea(design) ? openQuestions({ ...design, versions: [idea] }) : [];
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

function wordlessReply({ text }: Prompt, { design }: TalkContext): string | null {
  if (/[\p{L}\p{N}]/u.test(text)) return null;
  const [next] = isIdea(design) ? openQuestions(design) : [];
  return `I can read only words here, so I changed nothing. ${next ? next.ask : 'What should I change?'}`;
}

function finishedReply(_: Prompt, { design, finished }: TalkContext): string | null {
  return finished ? `The story of ${design.id} is done, so I do not change its text.` : null;
}

function storyReply(prompt: Prompt): string | null {
  return mentions(prompt, ...STORY_STEPS) ? 'You start, finish or close the story, not the design. I changed nothing.' : null;
}

function answerReply(prompt: Prompt, { design, manager, write }: TalkContext): string | null {
  const [asked, next] = isIdea(design) ? openQuestions(design) : [];
  if (!asked) return null;
  write({ text: withAnswer(textOf(design), asked.section, prompt.text), author: manager, reason: reasonFor(asked.section) });
  if (next) return `I wrote that down. ${next.ask}`;
  return `I have what I need. Read the text of ${design.id} when it suits you, and tell me what to change.`;
}

function changeReply(prompt: Prompt, { design, manager, write }: TalkContext): string {
  const [section] = HINTS.find(([, words]) => mentions(prompt, ...words)) ?? ['Design' as const];
  const before = textOf(design);
  const text = withAnswer(before, section, prompt.text);
  const refusal = partsRefusal(text, before);
  if (refusal) return `I did not write that. ${refusal} Tell me in fewer words.`;
  write({ text, author: manager, reason: prompt.text });
  return `I wrote that into ${section}. Look at the change, and tell me if I understood you wrong.`;
}

export function designReply(prompt: string, context: TalkContext): string {
  const read = readPrompt(prompt);
  return firstReply(read, context, [wordlessReply, finishedReply, storyReply, answerReply], (talk) => changeReply(read, talk));
}
