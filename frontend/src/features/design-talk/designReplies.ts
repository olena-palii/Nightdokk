import { partsRefusal } from '@/domain/designParts';
import { isUnfinishedIdea, startedAsIdea, talkReason, untoldSections, type Design, type TalkSection } from '@/domain/designs';
import { sectionBody, textOf, writeSection, type DesignSection, type DesignVersion } from '@/domain/designText';
import { firstReply, mentions, readPrompt, type Prompt } from '@/features/manager-chat/replyRules';

export interface TalkContext {
  design: Design;
  manager: string;
  finished: boolean;
  write: (version: Omit<DesignVersion, 'at'>) => void;
}

const QUESTIONS: Readonly<Record<TalkSection, string>> = {
  Goal: 'What should be different for you when this is done?',
  Design: 'What do you see and do, step by step?',
  'Done when': 'How will we know that it works? Name what I should prove to you.',
  'Out of scope': 'What should we leave out for now?',
};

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

export function greeting(design: Design, finished: boolean): string {
  if (finished) return `The story is done, so “${design.title}” does not change any more.`;
  const [idea] = design.versions;
  const [first] = idea && startedAsIdea(design) ? untoldSections({ ...design, versions: [idea] }) : [];
  return first
    ? `I read your idea. I will ask a few questions, write the design from your answers and show it to you. ${QUESTIONS[first]}`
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
  const [next] = isUnfinishedIdea(design) ? untoldSections(design) : [];
  return `I can read only words here, so I changed nothing. ${next ? QUESTIONS[next] : 'What should I change?'}`;
}

function finishedReply(_: Prompt, { design, finished }: TalkContext): string | null {
  return finished ? `The story of ${design.id} is done, so I do not change its text.` : null;
}

function storyReply(prompt: Prompt): string | null {
  return mentions(prompt, ...STORY_STEPS) ? 'You start, finish or close the story, not the design. I changed nothing.' : null;
}

function answerReply(prompt: Prompt, { design, manager, write }: TalkContext): string | null {
  const [asked, next] = isUnfinishedIdea(design) ? untoldSections(design) : [];
  if (!asked) return null;
  write({ text: withAnswer(textOf(design), asked, prompt.text), author: manager, reason: talkReason(asked) });
  if (next) return `I wrote that down. ${QUESTIONS[next]}`;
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
