import type { Follow } from './follows';
import type { TicketSignal } from './ticketSignal';
import type { EffortLevel } from './effort';
import type { ManagerProof, ShownProof } from './proofs';
import type { RunModelId } from './types';

export type LogKind = 'decision' | 'yours' | 'blocker' | 'proof' | 'event';

export interface LogEntry {
  id: string;
  day: string;
  time: string;
  by: string;
  kind: LogKind;
  what: string;
  result: string;
}

interface RegularWork {
  work: string;
  when: string;
  lastDone: string;
}

export interface DoneCriterion {
  text: string;
  done?: true;
  proofId?: string;
}

export interface OpenQuestion {
  question: string;
  reason: string;
  options: readonly string[];
  recommended?: { option: string; reason: string };
  draft?: string;
}

export interface Answer {
  question: string;
  answer: string;
}

export type RunQuestionRule = 'answer' | 'leave';

export interface ManagerSettings {
  model: RunModelId;
  effort: EffortLevel;
  maxRuns: number;
  whenRunAsks: RunQuestionRule;
}

export type Approver = 'you' | 'auto' | 'manager';

export type ActionRule = 'itself' | 'asks';

export interface ManagerAction {
  what: string;
  rule: ActionRule;
}

export type OwnPage = 'Prevention' | 'Experiments' | 'Notes';

export interface PageSkill {
  page: string;
  skill: string | null;
  help: string;
}

export type ManagerLanguage = 'en' | 'uk';

export const MANAGER_LANGUAGES: Readonly<Record<ManagerLanguage, { label: string; speech: string }>> = {
  en: { label: 'English', speech: 'en-US' },
  uk: { label: 'Ukrainian', speech: 'uk-UA' },
};

export interface ManagerProfile extends ManagerSettings {
  name: string;
  about: string;
  wakes: string;
  opensOn: readonly (OwnPage | 'Its own board')[];
  pageSkills: readonly PageSkill[];
  agent: string;
  skills: string[];
  routingSkill: string | null;
  actions: readonly ManagerAction[];
}

export interface Manager {
  id: string;
  name: string;
  emoji: string;
  projectId: string | null;
  boardId: string | null;
  goal: string;
  profile: string;
  overrides: Partial<ManagerSettings>;
  approver: Approver;
  criteria: readonly DoneCriterion[];
  outOfScope: readonly string[];
  regularWork: readonly RegularWork[];
  log: readonly LogEntry[];
  proofs: readonly ManagerProof[];
  archivedOn?: string;
  lead?: true;
  follows?: readonly Follow[];
  questions: readonly OpenQuestion[];
}

export interface RunAdvice {
  managerId: string;
  option: string;
  reason: string;
}

export type ManagerState = 'needs_you' | 'failed' | 'working' | 'waiting';

export function managerState(tickets: readonly Pick<TicketSignal, 'state'>[]): ManagerState {
  const states = new Set(tickets.map(({ state }) => state));
  if (states.has('needs_you') || states.has('review_ready')) return 'needs_you';
  if (states.has('failed')) return 'failed';
  return states.has('working') ? 'working' : 'waiting';
}

export function criterionDone(criterion: DoneCriterion, proofs: readonly ShownProof[]): boolean {
  return criterion.done === true || proofs.some((proof) => proof.id === criterion.proofId && proof.state === 'proven');
}

export function settingsOf(manager: Pick<Manager, 'overrides'>, profile: ManagerSettings): ManagerSettings {
  const { model, effort, maxRuns, whenRunAsks } = profile;
  return { model, effort, maxRuns, whenRunAsks, ...manager.overrides };
}

export function withOwnModel(manager: Manager, profiles: readonly ManagerProfile[]): Manager {
  const profile = profiles.find(({ name }) => name === manager.profile);
  if (!profile) throw new Error(`Manager ${manager.name} has an unknown profile`);
  const { model, effort } = profile;
  return { ...manager, overrides: { model, effort, ...manager.overrides } };
}

const PROOF_ORDER: Record<ShownProof['state'], number> = { review: 0, missing: 1, proven: 2 };

export function reviewFirst(proofs: readonly ShownProof[]): ShownProof[] {
  return [...proofs].sort((a, b) => PROOF_ORDER[a.state] - PROOF_ORDER[b.state]);
}

export function logByDay(log: readonly LogEntry[]): { day: string; entries: LogEntry[] }[] {
  const newestFirst = [...log].sort((a, b) => `${b.day} ${b.time}`.localeCompare(`${a.day} ${a.time}`));
  const days = [...new Set(newestFirst.map((entry) => entry.day))];
  return days.map((day) => ({ day, entries: newestFirst.filter((entry) => entry.day === day) }));
}

export function nameProblem(name: string, others: readonly string[]): string | null {
  const wanted = name.trim().toLowerCase();
  if (!wanted) return 'A manager needs a name.';
  return others.some((other) => other.trim().toLowerCase() === wanted) ? 'Another manager has this name.' : null;
}

export function questionText({ question, options }: OpenQuestion): string {
  return [question, ...options.map((option, index) => `${String.fromCharCode(65 + index)}) ${option}`)].join('\n');
}

export function withDraft<Item extends OpenQuestion>(questions: readonly Item[], question: string, draft: string): Item[] {
  return questions.map((item) => (item.question === question ? { ...item, draft } : item));
}

export function splitAnswers<Item extends OpenQuestion>(questions: readonly Item[]): { answers: Answer[]; open: Item[] } {
  const answerTo = ({ draft = '' }: OpenQuestion) => draft.trim();
  return {
    answers: questions.flatMap((item) => (answerTo(item) ? [{ question: item.question, answer: answerTo(item) }] : [])),
    open: questions.filter((item) => !answerTo(item)),
  };
}
