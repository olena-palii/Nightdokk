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
} from './designText';
import { matchesSearch } from './keys';
import type { TicketSource } from './designLines';
import type { Proof, ProofEvidence } from './proofs';
import { splitReferences } from './references';
import type { InboxImage, StatusChange } from './types';

export const designStatuses = ['idea', 'design', 'in_progress', 'implemented', 'cancelled'] as const;
export type DesignStatus = (typeof designStatuses)[number];

export interface DesignProof extends Proof {
  criterion: string;
}

export interface DesignPlace {
  kind: 'board' | 'ticket';
  id: string;
}

export interface DesignLead {
  manager: string;
  from: string;
  to: string | null;
}

export interface Design extends DesignText {
  id: string;
  title: string;
  status: DesignStatus;
  projectId: string;
  managers: readonly DesignLead[];
  place: DesignPlace | null;
  tags: readonly string[];
  createdAt: string;
  workedAt: string | null;
  proofs: readonly DesignProof[];
  images: readonly InboxImage[];
  pictures: Readonly<Record<string, ProofEvidence>>;
  sources: readonly TicketSource[];
  closing: { at: string; text: string } | null;
  history: readonly StatusChange<DesignStatus>[];
}

export function managerOf({ managers }: Pick<Design, 'managers'>): string | null {
  return managers.find(({ to }) => to === null)?.manager ?? null;
}

export interface DesignBook {
  designs: readonly Design[];
  lastNumber: number;
}

const NEXT_STATUSES: Record<DesignStatus, readonly DesignStatus[]> = {
  idea: ['design', 'cancelled'],
  design: ['in_progress', 'cancelled'],
  in_progress: ['implemented', 'cancelled'],
  implemented: ['in_progress'],
  cancelled: ['idea', 'design'],
};

export function isClosed({ status }: Pick<Design, 'status'>): boolean {
  return status === 'implemented' || status === 'cancelled';
}

export function reopenStatus(design: Design): DesignStatus | null {
  if (design.status === 'implemented') return 'in_progress';
  if (design.status !== 'cancelled') return null;
  return missingText(design) === null ? 'design' : 'idea';
}

export function proofOf({ proofs }: Pick<Design, 'proofs'>, criterion: string): DesignProof | null {
  return proofs.find((proof) => proof.criterion === criterion) ?? null;
}

function missingText(design: Design): string | null {
  const text = textOf(design);
  if (sectionBody(text, 'Goal') === '') return 'The goal is not written yet.';
  return criteriaOf(text).length === 0 ? 'There are no acceptance criteria yet.' : null;
}

export function approvalRefusal(design: Design): string | null {
  if (isClosed(design)) return 'A closed design does not change.';
  if (design.status === 'idea') return 'An idea needs no approval.';
  return missingText(design);
}

function unapproved(design: Design): string | null {
  if (!lastApproval(design)) return 'Approve the design first.';
  return changesToApprove(design).length > 0 ? 'Approve the changes that wait for you first.' : null;
}

const unplaced = ({ place }: Design) => (place ? null : 'Choose its board or ticket first.');

function unproven(design: Design): string | null {
  const left = criteriaOf(textOf(design)).filter((criterion) => proofOf(design, criterion)?.state !== 'proven').length;
  return left === 0 ? null : `${String(left)} ${left === 1 ? 'criterion has' : 'criteria have'} no accepted proof.`;
}

export function moveRefusal(design: Design, status: DesignStatus): string | null {
  if (!NEXT_STATUSES[design.status].includes(status)) return 'This step is not possible now.';
  if (isClosed(design)) return status === reopenStatus(design) ? null : 'This step is not possible now.';
  if (status === 'in_progress') return approvalRefusal(design) ?? unapproved(design) ?? unplaced(design);
  if (status === 'implemented') return missingText(design) ?? unproven(design) ?? unapproved(design);
  return null;
}

const REASONS: Record<DesignStatus, string> = {
  idea: 'Created',
  design: 'Discussion started',
  in_progress: 'Work started',
  implemented: 'Closed by you',
  cancelled: 'Cancelled by you',
};

export function designChange(from: DesignStatus | null, to: DesignStatus, at: string): StatusChange<DesignStatus> {
  return { at, from, to, by: 'You', reason: from !== null && isClosed({ status: from }) ? 'Opened again' : REASONS[to] };
}

export function moveDesign(design: Design, status: DesignStatus, text: string, at: string): Design {
  const closes = isClosed({ status });
  if (moveRefusal(design, status) !== null || (closes && text.trim() === '')) return design;
  return {
    ...design,
    status,
    place: status === 'cancelled' ? null : design.place,
    workedAt: at,
    closing: closes ? { at, text: text.trim() } : design.closing,
    history: [...design.history, designChange(design.status, status, at)],
  };
}

export function approveDesign(design: Design, version: number, at: string): Design {
  return approvalRefusal(design) === null ? approveText(design, version, at) : design;
}

export function writeDesign(design: Design, version: DesignVersion): Design {
  return isClosed(design) ? design : saveVersion(design, version);
}

export function acceptProof(design: Design, proofId: string): Design {
  if (isClosed(design)) return design;
  return {
    ...design,
    proofs: design.proofs.map((proof) => (proof.id === proofId && proof.state === 'review' ? { ...proof, state: 'proven' } : proof)),
  };
}

export function waitsForYou(design: Design): boolean {
  if (isClosed(design) || design.status === 'idea') return false;
  return lastApproval(design) ? changesToApprove(design).length > 0 : approvalRefusal(design) === null;
}

export function mentionedIn(designs: readonly Design[], id: string): Design[] {
  return designs.filter((design) => design.id !== id && splitReferences(textOf(design)).some(({ text }) => text === id));
}

export function updatedAt({ createdAt, workedAt, versions, approvals, closing }: Design): string {
  const times = [...versions, ...approvals, ...(closing ? [closing] : [])].map(({ at }) => at);
  return [...times, workedAt ?? createdAt].reduce((latest, at) => (at > latest ? at : latest), createdAt);
}

export interface NewIdea {
  title: string;
  projectId: string;
  text: string;
  images?: readonly InboxImage[];
}

export function addIdea(book: DesignBook, { title, projectId, text, images = [] }: NewIdea, at: string): DesignBook {
  const lastNumber = book.lastNumber + 1;
  const idea: Design = {
    id: `design-${String(lastNumber)}`,
    title: title.trim(),
    status: 'idea',
    projectId,
    managers: [],
    place: null,
    tags: [],
    createdAt: at,
    workedAt: null,
    versions: [{ text: text.trim(), author: 'You', reason: 'The idea', at }],
    approvals: [],
    proofs: [],
    images,
    pictures: {},
    sources: [],
    closing: null,
    history: [designChange(null, 'idea', at)],
  };
  return { designs: [idea, ...book.designs], lastNumber };
}

export function withdrawIdea(book: DesignBook, id: string): DesignBook {
  const idea = book.designs.find((design) => design.id === id);
  if (idea?.status !== 'idea' || idea.versions.length > 1) return book;
  return { ...book, designs: book.designs.filter((design) => design !== idea) };
}

export const ANY = 'any' as const;
export const NO_MANAGER = 'none';
const MANAGER = 'manager:';

export interface DesignFilter {
  status: DesignStatus | typeof ANY;
  manager: string;
  areas: readonly string[];
  features: readonly string[];
  query: string;
}

export const EVERY_DESIGN: DesignFilter = { status: ANY, manager: ANY, areas: [], features: [], query: '' };

const managerValue = (design: Design) => {
  const manager = managerOf(design);
  return manager === null ? NO_MANAGER : `${MANAGER}${manager}`;
};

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

export function managerOptions(designs: readonly Design[], chosen: string = ANY): { value: string; label: string }[] {
  const kept = chosen.startsWith(MANAGER) ? [chosen.slice(MANAGER.length)] : [];
  const names = [...new Set([...designs.flatMap((design) => managerOf(design) ?? []), ...kept])].sort();
  return [
    { value: ANY, label: 'Any manager' },
    { value: NO_MANAGER, label: 'No manager' },
    ...names.map((name) => ({ value: `${MANAGER}${name}`, label: name })),
  ];
}

export function matchesDesign(design: Design, { status, manager, areas, features, query }: DesignFilter): boolean {
  if (status !== ANY && design.status !== status) return false;
  if (manager !== ANY && managerValue(design) !== manager) return false;
  if (!hasAny(design, 'areas', areas) || !hasAny(design, 'features', features)) return false;
  return matchesSearch(query, design.id, [design.title, ...design.tags, textOf(design)]);
}

export function byNewest(a: Design, b: Design): number {
  return updatedAt(b).localeCompare(updatedAt(a));
}
