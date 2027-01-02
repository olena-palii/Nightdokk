import {
  approveText,
  changesToApprove,
  criteriaOf,
  lastApproval,
  saveVersion,
  sectionBody,
  textOf,
  type DesignText,
  type DesignVersion,
  sectionsOf,
} from './designText';
import { matchesSearch } from './keys';
import type { TicketSource } from './designLines';
import type { OpenQuestion } from './managers';
import { runPoint, type RunPoint } from './proofs';
import type { Run } from './types';

export interface DesignQuestion extends OpenQuestion {
  askedBy: string;
  part?: string;
}

export interface DesignAnswer {
  question: string;
  answer: string;
  askedBy: string;
  at: string;
}

export interface Design extends DesignText {
  id: string;
  title: string;
  projectId: string;
  storyId: string;
  tags: readonly string[];
  createdAt: string;
  workedAt: string | null;
  sources: readonly TicketSource[];
  questions?: readonly DesignQuestion[];
  answers?: readonly DesignAnswer[];
}

export interface DesignBook {
  designs: readonly Design[];
  lastNumber: number;
}

export const designStates = ['draft', 'waiting', 'approved'] as const;
export type DesignState = (typeof designStates)[number];

export function proofOf({ id }: Pick<Design, 'id'>, criterion: string, runs: readonly Run[]): RunPoint | null {
  return runPoint(runs, (point) => point.design === id && point.text === criterion);
}

function missingText(design: Design): string | null {
  const text = textOf(design);
  if (sectionBody(text, 'Goal') === '') return 'The goal is not written yet.';
  return criteriaOf(text).length === 0 ? 'Done when has no points yet.' : null;
}

export const TALK_SECTIONS = ['Goal', 'Design', 'Done when', 'Out of scope'] as const;
export type TalkSection = (typeof TALK_SECTIONS)[number];

export const talkReason = (section: TalkSection) => `Your answer about: ${section}`;

function hasLook({ versions }: Design): boolean {
  const written = sectionsOf(versions[0]?.text ?? '').some(({ title, body }) => title === 'Design' && body !== '');
  return written || versions.some(({ reason }) => reason === talkReason('Design'));
}

function isTold(design: Design, section: TalkSection): boolean {
  const text = textOf(design);
  if (section === 'Done when') return criteriaOf(text).length > 0;
  return sectionBody(text, section) !== '' && (section !== 'Design' || hasLook(design));
}

export const startedAsIdea = ({ versions }: Design) => versions[0]?.reason === 'The idea';

export const untoldSections = (design: Design) => TALK_SECTIONS.filter((section) => !isTold(design, section));

export const isUnfinishedIdea = (design: Design) =>
  startedAsIdea(design) && design.approvals.length === 0 && untoldSections(design).length > 0;

const FINISHED = 'The story is done, so its design does not change.';

export function approvalRefusal(design: Design, finished: boolean): string | null {
  if (finished) return FINISHED;
  if (openQuestions(design, finished).length > 0) return 'Answer the questions first.';
  if (isUnfinishedIdea(design)) return 'Finish the discussion first.';
  return missingText(design);
}

export function approveDesign(design: Design, version: number, at: string, finished: boolean): Design {
  return approvalRefusal(design, finished) === null ? approveText(design, version, at) : design;
}

export function writeDesign(design: Design, version: DesignVersion, finished: boolean): Design {
  return finished ? design : saveVersion(design, version);
}

export function openQuestions(design: Design, finished: boolean): readonly DesignQuestion[] {
  return finished ? [] : (design.questions ?? []);
}

export function waitsForYou(design: Design, finished: boolean): boolean {
  if (finished) return false;
  if (openQuestions(design, finished).length > 0) return true;
  if (isUnfinishedIdea(design)) return false;
  return lastApproval(design) ? changesToApprove(design).length > 0 : missingText(design) === null;
}

export function designState(design: Design, finished: boolean): DesignState {
  if (waitsForYou(design, finished)) return 'waiting';
  return lastApproval(design) && changesToApprove(design).length === 0 ? 'approved' : 'draft';
}

export function updatedAt({ createdAt, workedAt, versions, approvals }: Design): string {
  const times = [...versions, ...approvals].map(({ at }) => at);
  return [...times, workedAt ?? createdAt].reduce((latest, at) => (at > latest ? at : latest), createdAt);
}

export interface NewIdea {
  title: string;
  projectId: string;
  storyId: string;
  text: string;
}

export function addIdea(book: DesignBook, { title, projectId, storyId, text }: NewIdea, at: string): DesignBook {
  const lastNumber = book.lastNumber + 1;
  const idea: Design = {
    id: `design-${String(lastNumber)}`,
    title: title.trim(),
    projectId,
    storyId,
    tags: [],
    createdAt: at,
    workedAt: null,
    versions: [{ text: text.trim(), author: 'You', reason: 'The idea', at }],
    approvals: [],
    sources: [],
  };
  return { designs: [idea, ...book.designs], lastNumber };
}

export const ANY = 'any' as const;
export const NO_MANAGER = 'none';
const MANAGER = 'manager:';

export interface DesignFilter {
  state: DesignState | typeof ANY;
  manager: string;
  areas: readonly string[];
  features: readonly string[];
  query: string;
}

export const EVERY_DESIGN: DesignFilter = { state: ANY, manager: ANY, areas: [], features: [], query: '' };

const managerValue = (manager: string | null) => (manager === null ? NO_MANAGER : `${MANAGER}${manager}`);

const TAG_GROUPS = { areas: 'area/', features: 'feature/' } as const;
type TagGroup = keyof typeof TAG_GROUPS;

function tagsOf({ tags }: Pick<Design, 'tags'>, group: TagGroup): string[] {
  const prefix = TAG_GROUPS[group];
  return tags.filter((tag) => tag.startsWith(prefix)).map((tag) => tag.slice(prefix.length));
}

export function tagChoices(designs: readonly Design[], group: TagGroup, filter: Pick<DesignFilter, TagGroup>): string[] {
  return [...new Set([...designs.flatMap((design) => tagsOf(design, group)), ...filter[group]])].sort();
}

export function withoutFullGroups(filter: DesignFilter, designs: readonly Design[]): DesignFilter {
  const kept = (group: TagGroup) => {
    const all = tagChoices(designs, group, { areas: [], features: [] });
    return all.every((tag) => filter[group].includes(tag)) ? [] : filter[group];
  };
  return { ...filter, areas: kept('areas'), features: kept('features') };
}

function hasAny(design: Design, group: TagGroup, wanted: readonly string[]): boolean {
  return wanted.length === 0 || tagsOf(design, group).some((tag) => wanted.includes(tag));
}

export function managerOptions(managers: readonly (string | null)[], chosen: string = ANY): { value: string; label: string }[] {
  const kept = chosen.startsWith(MANAGER) ? [chosen.slice(MANAGER.length)] : [];
  const names = [...new Set([...managers.flatMap((manager) => manager ?? []), ...kept])].sort();
  return [
    { value: ANY, label: 'Any manager' },
    { value: NO_MANAGER, label: 'No manager' },
    ...names.map((name) => ({ value: `${MANAGER}${name}`, label: name })),
  ];
}

export interface DesignContext {
  leader: string | null;
  finished: boolean;
}

export function matchesDesign(
  design: Design,
  { leader, finished }: DesignContext,
  { state, manager, areas, features, query }: DesignFilter,
): boolean {
  if (state !== ANY && designState(design, finished) !== state) return false;
  if (manager !== ANY && managerValue(leader) !== manager) return false;
  if (!hasAny(design, 'areas', areas) || !hasAny(design, 'features', features)) return false;
  return matchesSearch(query, design.id, [design.title, ...design.tags, textOf(design)]);
}

export function byNewest(a: Design, b: Design): number {
  return updatedAt(b).localeCompare(updatedAt(a));
}
