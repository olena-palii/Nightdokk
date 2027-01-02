import { ExpectedError } from './errors.ts';
import type { EventPayloads } from './events.ts';
import type { WorktreeInfo, WorktreeStatus } from './project.ts';
import type { Conversation, GitHubRepository, NewAnswer, NewPullRequest, PullRequest, PullRequestReading } from './pullRequests.ts';

export interface Place {
  readonly kind: 'session' | 'check';
  readonly id: string;
}

export interface ProjectPlace {
  readonly id: string;
  readonly folder: 'owner' | 'copy';
}

export interface ContainerOrder {
  readonly attempt: string;
  readonly owner: Place;
  readonly workspace: Place;
  readonly image: string;
  readonly command: readonly string[];
  readonly provider: string | null;
  readonly hosts: readonly string[];
  readonly needs_graphics: boolean;
}

export interface ContainerInfo {
  readonly id: string;
  readonly attempt: string | null;
  readonly session: string;
  readonly running: boolean;
  readonly started: boolean;
  readonly network_open: boolean;
  readonly exit_code: number | null;
}

export interface LogRequest {
  readonly container: string;
  readonly after: number;
  readonly follow: boolean;
  readonly max_bytes: number | null;
}

export interface ContainerCeiling {
  readonly cpus: number;
  readonly memory_bytes: number;
}

export interface ContainerReading {
  readonly container: string;
  readonly session: string;
  readonly cpu_micros: number;
  readonly taken_micros: number;
  readonly memory_bytes: number;
}

export class NoSuchContainerError extends ExpectedError {
  override readonly name = 'NoSuchContainerError';
}

export interface ContainerPort {
  create(order: ContainerOrder): Promise<string>;
  start(containerId: string): Promise<void>;
  stop(containerId: string): Promise<void>;
  remove(containerId: string): Promise<void>;
  discard(containerId: string): Promise<void>;
  releaseNetwork(containerId: string): Promise<EventPayloads['network_blocked'] | null>;
  removeAbandonedNetworks(): Promise<void>;
  inspect(containerId: string): Promise<ContainerInfo>;
  list(): Promise<ContainerInfo[]>;
  readLines(request: LogRequest, signal?: AbortSignal): AsyncIterable<string>;
  ceiling(): Promise<ContainerCeiling>;
  load(): Promise<ContainerReading[]>;
}

export interface LimitRequest {
  readonly provider: string;
  readonly image: string;
  readonly hosts: readonly string[];
  readonly command: readonly string[];
  readonly input_lines: readonly string[];
}

export interface NodePort {
  isAvailable(): Promise<boolean>;
  hasImage(image: string): Promise<boolean | null>;
  isImageOld(image: string, label: string): Promise<boolean>;
  checkFreeSpace(): Promise<number>;
  workspaceProblem(provider: string, workspace: Place): Promise<string | null>;
  askLimits(request: LimitRequest, signal?: AbortSignal): AsyncIterable<string>;
  signInMark(provider: string): Promise<string | null>;
}

export interface ProjectFolderPort {
  setFolder(project: { id: string; folder: string; worktrees: string | null }): Promise<void>;
  lookAt(path: string): Promise<{ exists: boolean; readable: boolean }>;
  listWorktrees(projectId: string): Promise<WorktreeInfo[]>;
  worktreeStatuses(projectId: string): Promise<WorktreeStatus[]>;
  remoteUrl(project: ProjectPlace): Promise<string | null>;
  manifestNames(project: ProjectPlace): Promise<string[]>;
}

export interface WorkspaceBranch {
  readonly project: ProjectPlace;
  readonly workspace: Place;
  readonly branch: string;
}

export interface AddedText {
  readonly where: string;
  readonly text: string;
  readonly path: string | null;
}

export interface WorkspacePort {
  clone(order: WorkspaceBranch & { worktree: string | null }): Promise<void>;
  cloneCommit(order: { project: ProjectPlace; commit: string; workspace: Place }): Promise<void>;
  look(workspace: Place): Promise<{ exists: boolean; folder: string | null }>;
  hasUncommittedChanges(workspace: Place): Promise<boolean>;
  remove(workspace: Place): Promise<void>;
  fetchBranch(order: WorkspaceBranch & { checked: string | null }): Promise<{ changed: boolean; head: string }>;
  addedByBranch(order: WorkspaceBranch): Promise<{ head: string; texts: readonly AddedText[] }>;
}

export interface FoundSecret {
  readonly rule: string;
  readonly where: string;
}

export interface SecretSearchPort {
  isReady(): Promise<boolean>;
  findInBranch(order: WorkspaceBranch & { limit: number }): Promise<{ head: string; secrets: readonly FoundSecret[] }>;
  findInTexts(texts: readonly AddedText[]): Promise<FoundSecret[]>;
}

export interface FilePiece {
  readonly version: string;
  readonly content: Uint8Array;
  readonly is_last: boolean;
}

export interface SessionFilesPort {
  createFolders(sessionId: string): Promise<void>;
  copyArtifacts(sourceSessionId: string, targetSessionId: string): Promise<void>;
  readArtifact(file: { session: string; path: string; offset: number; size: number }): Promise<FilePiece>;
  writeAttachment(file: { session: string; name: string; content: Uint8Array }): Promise<void>;
  removeAttachment(sessionId: string, name: string): Promise<void>;
  deleteArtifacts(sessionId: string): Promise<void>;
  startCheck(checkId: string): Promise<void>;
  createCheckArtifacts(checkId: string): Promise<void>;
  deleteCheck(checkId: string): Promise<void>;
}

export interface RemoteGitPort {
  push(order: { project: ProjectPlace; url: string; branch: string; commit: string }, signal?: AbortSignal): Promise<boolean>;
  newSubjects(project: ProjectPlace, commit: string): Promise<string[]>;
  hasWork(project: ProjectPlace, commit: string, base: string): Promise<boolean>;
  refreshCopy(copy: { project: string; url: string; base: string }, signal?: AbortSignal): Promise<void>;
  writeNewestBase(order: { project: string; base: string; known: string; session: string; name: string }): Promise<boolean>;
}

export interface GitHubPort {
  read(repository: GitHubRepository, number: number, signal?: AbortSignal): Promise<PullRequestReading>;
  find(repository: GitHubRepository, branch: string, signal?: AbortSignal): Promise<PullRequest | null>;
  open(repository: GitHubRepository, wanted: NewPullRequest, signal?: AbortSignal): Promise<PullRequest>;
  close(repository: GitHubRepository, number: number, signal?: AbortSignal): Promise<PullRequest>;
  reopen(repository: GitHubRepository, number: number, signal?: AbortSignal): Promise<PullRequest>;
  merge(repository: GitHubRepository, wanted: { number: number; commit: string; title: string }, signal?: AbortSignal): Promise<string>;
  rerun(repository: GitHubRepository, commit: string, signal?: AbortSignal): Promise<boolean>;
  log(repository: GitHubRepository, url: string, signal?: AbortSignal): Promise<string>;
  comments(repository: GitHubRepository, number: number, signal?: AbortSignal): Promise<Conversation[]>;
  answer(repository: GitHubRepository, number: number, answer: NewAnswer, signal?: AbortSignal): Promise<void>;
  setResolved(thread: string, resolved: boolean, signal?: AbortSignal): Promise<void>;
}

export interface Executor {
  readonly node: NodePort;
  readonly containers: ContainerPort;
  readonly projects: ProjectFolderPort;
  readonly workspaces: WorkspacePort;
  readonly files: SessionFilesPort;
  readonly secrets: SecretSearchPort;
  readonly remoteGit: RemoteGitPort;
  readonly github: GitHubPort;
}

export interface Executors {
  of(nodeId: string): Executor;
}

export interface ExecutorsForRecovery {
  beforeRecovery(nodeId: string): Executor;
}
