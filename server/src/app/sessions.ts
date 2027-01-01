import type { Artifact } from '../core/artifact.ts';
import type { Executors, ProjectPlace } from '../core/executor.ts';
import type { Locks } from '../core/lock.ts';
import type { ClockPort, ConnectionsPort } from '../core/providers.ts';
import type { BranchFetch, Session } from '../core/session.ts';
import type { QueueHold } from '../core/starts.ts';
import type { Spawn } from './background.ts';
import type { StartGate } from './starting.ts';

export type SessionSource =
  | { readonly kind: 'source_ref' }
  | { readonly kind: 'project'; readonly folder: ProjectPlace['folder'] }
  | { readonly kind: 'workspace_of'; readonly previous: string };

export interface StartOptions {
  readonly source: SessionSource;
  readonly tags?: readonly string[];
  readonly saveWith?: (session: Session) => undefined;
}

export interface SignInQuestions {
  mayStart(provider: string, sessionId: string | null): boolean;
  queueHold(provider: string, sessionId: string | null): QueueHold | null;
}

export interface SessionsForRuns {
  readonly starts: StartGate;
  start(session: Session, prompt: string, options: StartOptions): Promise<Session>;
  continueWork(session: Session, prompt: string, saveWith: () => undefined): Promise<Session>;
  archiveSteps(sessionIds: readonly string[], endRun: () => undefined): void;
  mayStillRun(session: Session): Promise<boolean>;
  fetchBranch(sessionId: string): Promise<BranchFetch | null>;
  readonly signIns: SignInQuestions;
}

export interface NewSession {
  readonly project_id: string;
  readonly node_id: string | null;
  readonly title: string;
  readonly provider: string;
  readonly agent: string;
  readonly mode: string;
  readonly prompt: string;
  readonly tags: readonly string[];
  readonly needs_graphics: boolean;
  readonly source_ref: string | null;
}

export interface ReplyFile {
  readonly name: string;
  readonly mime_type: string;
  readonly content: Uint8Array;
}

export interface SessionActions {
  create(wanted: NewSession): Promise<Session>;
  reply(sessionId: string, question: number, text: string, files: readonly ReplyFile[]): Promise<Session>;
  cancel(sessionId: string): Session;
  archive(sessionId: string): Session;
  previewArchive(sessionId: string): Promise<{ stops_agent: boolean; uncommitted_changes: boolean | null }>;
  acknowledgeStop(sessionId: string, number: number): Session;
  files(sessionId: string): Promise<{ path: string | null }>;
  openArtifact(sessionId: string, artifactId: string): Promise<{ artifact: Artifact; content: AsyncIterable<Uint8Array> }>;
}

export type ProjectPlaceOf = (session: Session) => ProjectPlace;

export interface ContainersInUse {
  using<T>(ownerId: string, work: () => Promise<T>): Promise<T>;
  has(ownerId: string): boolean;
}

export interface ServerDisk {
  checkFreeSpace(): Promise<void>;
}

export interface SessionHost {
  readonly serverDisk: ServerDisk;
  readonly executors: Executors;
  readonly clock: ClockPort;
  readonly connections: ConnectionsPort;
  readonly containersInUse: ContainersInUse;
  readonly logTurns: Locks;
  readonly spawn: Spawn;
  readonly projectPlaceOf: ProjectPlaceOf;
}
