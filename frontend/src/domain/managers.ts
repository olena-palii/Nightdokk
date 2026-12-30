import type { PlanWave, Wave } from './planWaves';
import type { EffortLevel } from './effort';
import type { Proof } from './proofs';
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

export type ActionRule = 'itself' | 'asks';

export interface ManagerAction {
  what: string;
  rule: ActionRule;
}

export type OwnPage = 'Prevention' | 'Experiments';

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

export interface BoardLead {
  boardId: string;
  from: string;
  to: string | null;
}

export interface Manager {
  id: string;
  name: string;
  emoji: string;
  projectId: string | null;
  boards: readonly BoardLead[];
  goal: string;
  profile: string;
  overrides: Partial<ManagerSettings>;
  criteria: readonly DoneCriterion[];
  outOfScope: readonly string[];
  waves: readonly Wave[];
  regularWork: readonly RegularWork[];
  log: readonly LogEntry[];
  proofs: readonly Proof[];
  archivedOn?: string;
  questions: readonly OpenQuestion[];
}

export interface RunAdvice {
  managerId: string;
  option: string;
  reason: string;
}

export function currentWave(waves: readonly PlanWave[]): PlanWave | null {
  return waves.find((wave) => wave.rows.some((row) => row.state !== 'done')) ?? null;
}

export type ManagerState = 'needs_you' | 'failed' | 'working' | 'waiting';

export function managerState(waves: readonly PlanWave[]): ManagerState {
  const states = new Set(waves.flatMap((wave) => wave.rows.map((row) => row.state)));
  if (states.has('needs_you') || states.has('review_ready')) return 'needs_you';
  if (states.has('failed')) return 'failed';
  return states.has('working') ? 'working' : 'waiting';
}

export function criterionDone(criterion: DoneCriterion, proofs: readonly Proof[]): boolean {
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

const PROOF_ORDER: Record<Proof['state'], number> = { review: 0, missing: 1, proven: 2 };

export function reviewFirst(proofs: readonly Proof[]): Proof[] {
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

export function withDraft(questions: readonly OpenQuestion[], question: string, draft: string): OpenQuestion[] {
  return questions.map((item) => (item.question === question ? { ...item, draft } : item));
}

export function splitAnswers(questions: readonly OpenQuestion[]): { answers: Answer[]; open: OpenQuestion[] } {
  const answerTo = ({ draft = '' }: OpenQuestion) => draft.trim();
  return {
    answers: questions.flatMap((item) => (answerTo(item) ? [{ question: item.question, answer: answerTo(item) }] : [])),
    open: questions.filter((item) => !answerTo(item)),
  };
}
