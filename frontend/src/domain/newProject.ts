import type { PaletteId } from './types';

export const PROJECTS_FOLDER = 'projects';
export const CONFIGS_FOLDER = 'projects-configs';

export const projectPath = (folder: string) => `${PROJECTS_FOLDER}/${folder}`;

export const NIGHTDOKK_FOLDER = '.';

export const repoPathLabel = (repoPath: string) => (repoPath === NIGHTDOKK_FOLDER ? 'Nightdokk itself (repository root)' : repoPath);
export const configPath = (folder: string) => `${CONFIGS_FOLDER}/${folder}.yml`;

const FOLDER = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const KEY = /^[A-Z]{2,5}$/;
const HTTPS_REMOTE = /^https:\/\/[^\s/@]+(?::\d+)?\/[^\s]+$/;
const SSH_REMOTE = /^(?:ssh:\/\/)?[\w.-]+@[\w.-]+(?::\d+)?[:/][^\s]+$/;

export interface NewProjectInput {
  remote: string;
  folder: string;
  key: string;
  paletteId: PaletteId | null;
}

export type CloneState = { status: 'cloning' } | { status: 'ready' } | { status: 'failed'; message: string };

export interface ProjectClone extends NewProjectInput {
  state: CloneState;
}

export interface TakenNames {
  folders: readonly string[];
  keys: readonly string[];
}

export interface NewProjectProblems {
  remote?: string;
  folder?: string;
  key?: string;
}

function lastSegment(remote: string): string {
  const path = remote.trim().replace(/\/+$/, '');
  const segment = path.split(/[/:]/).pop() ?? '';
  return segment.replace(/\.git$/i, '');
}

export function suggestFolder(remote: string): string {
  return lastSegment(remote)
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function suggestKey(folder: string, takenKeys: readonly string[]): string {
  const words = folder
    .toUpperCase()
    .split(/[^A-Z]+/)
    .filter(Boolean)
    .slice(0, 5);
  const last = words.at(-1);
  if (!last) return '';
  const initials = words.length === 1 ? last.slice(0, 2) : words.map((word) => word[0]).join('');
  let key = initials;
  for (const letter of last.slice(words.length === 1 ? 2 : 1)) {
    if (!takenKeys.includes(key) || key.length === 5) break;
    key += letter;
  }
  return key.length < 2 ? '' : key;
}

export function remoteProblem(remote: string): string | undefined {
  const value = remote.trim();
  if (!value) return 'Enter the git remote to clone.';
  if (!HTTPS_REMOTE.test(value) && !SSH_REMOTE.test(value)) {
    return 'Use an HTTPS remote, like https://github.com/you/my-api.git, or SSH, like git@github.com:you/my-api.git.';
  }
  return undefined;
}

export function folderProblem(folder: string, taken: readonly string[]): string | undefined {
  if (!folder) return 'Enter a folder name.';
  if (!FOLDER.test(folder)) return 'Use lower-case letters and digits, with single dashes between words, like my-api.';
  if (taken.includes(folder)) return `${projectPath(folder)} is already a project.`;
  return undefined;
}

export function keyProblem(key: string, taken: readonly string[]): string | undefined {
  if (!key) return 'Enter a key prefix.';
  if (!KEY.test(key)) return 'Use 2 to 5 upper-case Latin letters, like MA.';
  if (taken.includes(key)) return `Another project already uses ${key}.`;
  return undefined;
}

export function newProjectProblems(input: NewProjectInput, taken: TakenNames): NewProjectProblems {
  const problems: NewProjectProblems = {};
  const remote = remoteProblem(input.remote);
  const folder = folderProblem(input.folder, taken.folders);
  const key = keyProblem(input.key, taken.keys);
  if (remote) problems.remote = remote;
  if (folder) problems.folder = folder;
  if (key) problems.key = key;
  return problems;
}

export const hasProblems = (problems: NewProjectProblems) => Object.keys(problems).length > 0;
