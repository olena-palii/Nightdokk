import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { PullRequestState } from '../../core/pullRequests.ts';

const FOLDER = path.join(import.meta.dirname, '../../../stories');
export const ROUND_SECONDS = 10;

const PodmanRequest = z.enum(['clone', 'clone_commit', 'create', 'start', 'stop', 'remove', 'discard', 'release_network', 'fetch']);
export type PodmanRequest = z.infer<typeof PodmanRequest>;
const LOOKS_AT_GITHUB = ['find', 'read', 'comments', 'log'] as const;
const CHANGES_ON_GITHUB = ['refresh_copy', 'push', 'open', 'close', 'reopen', 'merge', 'rerun', 'answer', 'resolve'] as const;
const GitHubRequest = z.enum([...LOOKS_AT_GITHUB, ...CHANGES_ON_GITHUB]);
export type GitHubRequest = z.infer<typeof GitHubRequest>;
const RequestName = z.union([PodmanRequest, GitHubRequest]);
export type RequestName = z.infer<typeof RequestName>;
const GitHubTrouble = z.enum(['refused', 'no answer', 'signed out', 'unreachable']);
export type GitHubTrouble = z.infer<typeof GitHubTrouble>;

const Call = z.strictObject({
  call: z.string().regex(/^(GET|POST|PUT|DELETE) \/api\//),
  body: z.json().optional(),
  form: z.record(z.string(), z.string()).optional(),
  files: z.array(z.strictObject({ name: z.string(), type: z.string(), content: z.string() })).optional(),
  save_as: z.string().optional(),
});
export type Call = z.infer<typeof Call>;

const PullRequestChange = z.strictObject({
  pull_request: z.int().min(7),
  checks: z.record(z.string(), z.enum(['passed', 'failed', 'broken', 'pending'])).optional(),
  logs: z.record(z.string(), z.string()).optional(),
  has_conflict: z.boolean().optional(),
  can_rerun: z.boolean().optional(),
  comment: z
    .strictObject({
      says: z.string(),
      thread: z.string().optional(),
      by: z.enum(['owner', 'stranger']).optional(),
      is_draft: z.boolean().optional(),
    })
    .optional(),
  threads: z.record(z.string(), z.enum(['open', 'resolved', 'deleted'])).optional(),
  becomes: PullRequestState.optional(),
});
export type PullRequestChange = z.infer<typeof PullRequestChange>;

const Step = z.union([
  Call,
  z.strictObject({ at_once: z.array(Call).min(2) }),
  z.strictObject({
    container: z.int().min(1),
    commits: z.string().optional(),
    answers: z.array(z.string()).optional(),
    says: z.array(z.string()).optional(),
    exits: z.int().optional(),
  }),
  z.strictObject({ pass_seconds: z.int().min(ROUND_SECONDS).multipleOf(ROUND_SECONDS) }),
  z.strictObject({ hold: RequestName }),
  z.strictObject({ let_go: RequestName }),
  z.strictObject({ next: PodmanRequest, gets: GitHubTrouble.extract(['refused', 'no answer']) }),
  z.strictObject({ next: GitHubRequest, gets: GitHubTrouble }),
  z.strictObject({ origin: z.enum(['GitHub', 'elsewhere']) }),
  z.strictObject({ main_moves_on: z.string() }),
  PullRequestChange,
  z.strictObject({ podman: z.enum(['gone', 'back']) }),
  z.strictObject({ restart: z.literal(true) }),
]);
export type Step = z.infer<typeof Step>;

const Story = z.strictObject({
  about: z.string().min(1),
  differs: z.string().min(1).optional(),
  steps: z.array(Step).min(1),
});
export type Story = z.infer<typeof Story>;

export interface PlayedStep {
  readonly step: unknown;
  readonly answers: unknown;
  readonly requests: unknown;
}

const read = (...names: string[]): string => readFileSync(path.join(FOLDER, ...names), 'utf8');
const namesIn = (...folders: string[]): string[] =>
  readdirSync(path.join(FOLDER, ...folders))
    .filter((name) => name.endsWith('.json'))
    .map((name) => path.basename(name, '.json'))
    .sort();

export const storyNames = (): string[] => namesIn();
export const readStory = (name: string): Story => Story.parse(JSON.parse(read(`${name}.json`)));
export const readShared = (name: string): unknown => JSON.parse(read('shared', `${name}.json`));
export const resultNames = (folder: 'results' | 'new-server'): string[] => namesIn(folder);
export const readResult = (folder: 'results' | 'new-server', name: string): PlayedStep[] =>
  JSON.parse(read(folder, `${name}.json`)) as PlayedStep[];

export const readWaiting = (): Map<string, string[]> =>
  new Map(
    read('waiting.txt')
      .split('\n')
      .filter((line) => line.trim() !== '' && !line.startsWith('#'))
      .map((line) => line.split('|').map((part) => part.trim()))
      .map(([name = '', pieces = '']) => [name, pieces.split(' ').filter((piece) => piece !== '')]),
  );
