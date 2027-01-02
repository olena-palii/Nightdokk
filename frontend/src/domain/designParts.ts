import { sectionBody, sectionsOf, type DesignPicture, type DesignPictures, type TextSection } from './designText';

export const MAX_PARTS = 7;
export const MAX_PART_WORDS = 100;

export interface DesignPart {
  title: string;
  body: string;
}

const PART = /^### /m;
const PICTURE = /^!\[[^\]]*\]\(([^)\s]+)\)\s*$/gm;

export function isParted(text: string): boolean {
  return sectionBody(text, 'Design').startsWith('### ');
}

export function partsOf(text: string): DesignPart[] {
  const body = sectionBody(text, 'Design');
  if (!isParted(text)) return body === '' ? [] : [{ title: 'Design', body }];
  const parts = body.split(PART).slice(1);
  return parts.reduce<DesignPart[]>((all, part) => {
    const [heading = '', ...lines] = part.split('\n');
    const title = heading.trim();
    const added = lines.join('\n').trim();
    const same = all.find((item) => item.title === title);
    if (!same) return [...all, { title, body: added }];
    return all.map((item) => (item === same ? { title, body: `${item.body}\n\n${added}`.trim() } : item));
  }, []);
}

const INTRO: readonly string[] = ['Goal', 'Why', 'Words'];
const SEPARATE: readonly string[] = ['Design', 'Done when'];

export function introOf(text: string): TextSection[] {
  return sectionsOf(text).filter(({ title }) => title === null || INTRO.includes(title));
}

export function closingOf(text: string): TextSection[] {
  return sectionsOf(text).filter(({ title }) => title !== null && !INTRO.includes(title) && !SEPARATE.includes(title));
}

export function picturesIn(body: string): string[] {
  return [...body.matchAll(PICTURE)].map((match) => match[1] ?? '');
}

export function withoutPictures(body: string): string {
  return body
    .replace(PICTURE, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const wordsOf = (body: string) => withoutPictures(body).match(/[\p{L}\p{N}]+(?:['’.,-][\p{L}\p{N}]+)*/gu) ?? [];

export function partsRefusal(text: string, before = ''): string | null {
  if (!isParted(text)) return null;
  const parts = partsOf(text);
  const old = isParted(before) ? partsOf(before) : [];
  if (parts.length > Math.max(MAX_PARTS, old.length))
    return `A design has at most ${String(MAX_PARTS)} parts. More means that it is two designs.`;
  const kept = new Set(old.map(({ title, body }) => `${title}\n${body}`));
  const long = parts.find(({ title, body }) => wordsOf(body).length > MAX_PART_WORDS && !kept.has(`${title}\n${body}`));
  return long ? `The part “${long.title}” is longer than ${String(MAX_PART_WORDS)} words.` : null;
}

export interface VersionContent {
  text: string;
  pictures: DesignPictures;
}

export interface ComparedBlock {
  body: string;
  pictures: readonly { name: string; picture: DesignPicture }[];
}

export type BlockChange = 'same' | 'changed' | 'new' | 'removed' | 'renamed';

export interface ComparedPart {
  title: string;
  was?: string;
  change: BlockChange;
  before?: ComparedBlock;
  after?: ComparedBlock;
}

interface Block extends ComparedBlock {
  title: string;
  part: boolean;
}

function blocksOf({ text, pictures }: VersionContent): Block[] {
  const block = (title: string, body: string, part = false): Block => ({
    title,
    part,
    body,
    pictures: picturesIn(body).flatMap((name) => {
      const picture = Object.hasOwn(pictures, name) ? pictures[name] : undefined;
      return picture ? [{ name, picture }] : [];
    }),
  });
  const parts = partsOf(text);
  const intro = introOf(text);
  const alone = parts.length === 0 ? intro.filter(({ title }) => title === null) : [];
  const sections = (list: readonly TextSection[]) => list.map(({ title, body }) => block(title ?? 'Introduction', body));
  const done = sectionBody(text, 'Done when');
  return [
    ...sections(intro.filter((section) => !alone.includes(section))),
    ...alone.map(({ body }) => block('Design', body, true)),
    ...parts.map(({ title, body }) => block(title, body, true)),
    ...sections(closingOf(text)),
    ...(done === '' ? [] : [block('Done when', done)]),
  ];
}

const sameBlock = (a: ComparedBlock, b: ComparedBlock) => a.body === b.body && JSON.stringify(a.pictures) === JSON.stringify(b.pictures);

const SAME_PART = 0.5;

function likeness(a: Block, b: Block): number {
  if (a.pictures.some(({ name }) => b.pictures.some((other) => other.name === name))) return 1;
  const first = new Set(wordsOf(a.body));
  const second = new Set(wordsOf(b.body));
  const shared = [...first].filter((word) => second.has(word)).length;
  const all = first.size + second.size - shared;
  return all === 0 ? 0 : shared / all;
}

const key = ({ title, part }: Block) => `${part ? 'part' : 'section'} ${title}`;

function renames(before: readonly Block[], after: readonly Block[]): ReadonlyMap<Block, Block> {
  const titles = new Set(after.map(key));
  const known = new Set(before.map(key));
  const gone = before.filter((block) => block.part && !titles.has(key(block)));
  const added = after.filter((block) => block.part && !known.has(key(block)));
  const pairs = gone
    .flatMap((old) => added.map((next) => ({ old, next, score: likeness(old, next) })))
    .filter(({ score }) => score >= SAME_PART)
    .sort((a, b) => b.score - a.score);
  const found = new Map<Block, Block>();
  const taken = new Set<Block>();
  for (const { old, next } of pairs) {
    if (found.has(next) || taken.has(old)) continue;
    found.set(next, old);
    taken.add(old);
  }
  return found;
}

function withOld(block: Block, old: Block | undefined, renamed: Block | undefined): ComparedPart {
  const after = { body: block.body, pictures: block.pictures };
  if (renamed) {
    return { title: block.title, was: renamed.title, change: 'renamed', before: renamed, after };
  }
  if (!old) return { title: block.title, change: 'new', after };
  return { title: block.title, change: sameBlock(old, block) ? 'same' : 'changed', before: old, after };
}

export function comparedParts(from: VersionContent, to: VersionContent): ComparedPart[] {
  const before = blocksOf(from);
  const after = blocksOf(to);
  const renamed = renames(before, after);
  const old = new Map(before.map((block) => [key(block), block]));
  const matched = new Map<Block, ComparedPart>();
  const compared = after.map((block) => {
    const pair = renamed.get(block);
    const same = old.get(key(block));
    const item = withOld(block, same, pair);
    const source = pair ?? same;
    if (source) matched.set(source, item);
    return item;
  });
  let previous: ComparedPart | null = null;
  for (const block of before) {
    const found = matched.get(block);
    if (found) {
      previous = found;
      continue;
    }
    const removed: ComparedPart = { title: block.title, change: 'removed', before: block };
    compared.splice(previous ? compared.indexOf(previous) + 1 : 0, 0, removed);
    previous = removed;
  }
  return compared;
}
