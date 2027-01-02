import type { Artifact } from './artifact.ts';
import type { DomainEvent, DomainEventKind, NewEvent } from './events.ts';
import type { ConfigSnapshot, Node, Project } from './project.ts';
import type { RunPullRequest } from './pullRequests.ts';
import type { OrchestratorRun, RunFacts, RunQuery, RunReturn } from './run.ts';
import type { Session } from './session.ts';
import type { SessionState } from './stateMachine.ts';
import type { Time } from './time.ts';
import type { LimitWindow, TokenCounts, TokenUsage, UsageRecord } from './usage.ts';

export type SynchronousWork<T> = () => T extends PromiseLike<unknown> ? never : T;

export interface TransactionPort {
  transaction<T>(work: SynchronousWork<T>): T;
}

export interface NodeRepositoryPort {
  listNodes(): Node[];
  saveHeartbeat(nodeId: string, online: boolean, at: Time): void;
}

export interface ProjectRepositoryPort {
  createProject(project: Project): void;
  getProject(projectId: string): Project;
  listProjects(): Project[];
  deleteProject(projectId: string): void;
}

export interface SnapshotRepositoryPort {
  saveOrGetSnapshot(snapshot: ConfigSnapshot): ConfigSnapshot;
  getSnapshot(snapshotId: string): ConfigSnapshot;
}

export interface SessionRepositoryPort extends TransactionPort {
  createSession(session: Session, tags?: readonly string[]): void;
  getSession(sessionId: string): Session;
  updateSession(session: Session): void;
  listSessions(wanted?: { projectId?: string; state?: SessionState; tag?: string }): Session[];
  listResumableSessions(): Session[];
  listRunningSessions(): Session[];
  listUnfetchedSessions(): Session[];
  hasWorkingSession(): boolean;
}

export interface EventRepositoryPort {
  appendEvent(sessionId: string, event: NewEvent, createdAt: Time): DomainEvent;
  claimNetworkReport(sessionId: string, containerId: string): boolean;
  countEvents(sessionId: string): number;
  listEvents(sessionId: string, wanted?: { afterId?: number; kind?: DomainEventKind }): DomainEvent[];
}

export interface TokenUsageRepositoryPort {
  recordUsage(record: UsageRecord): TokenUsage | null;
  usageByModel(sessionId: string): ReadonlyMap<string | null, TokenCounts>;
}

export interface LimitRepositoryPort {
  upsertLimit(window: LimitWindow): void;
  replaceTelemetry(provider: string, askedAt: Time, windows: readonly LimitWindow[]): void;
  listLimits(): LimitWindow[];
}

export interface ArtifactRepositoryPort {
  addArtifact(artifact: Artifact): void;
  listArtifacts(sessionId: string): Artifact[];
}

export interface OrchestratorRepositoryPort extends TransactionPort {
  createRun(run: OrchestratorRun, tags?: readonly string[]): void;
  getRun(runId: string): OrchestratorRun;
  updateRun(run: OrchestratorRun): void;
  listRunningRuns(): OrchestratorRun[];
  listWaitingRuns(): OrchestratorRun[];
  listQueuedRuns(): OrchestratorRun[];
  stepSessions(runId: string): Session[];
  recordHead(runId: string, commit: string, options: { handedOver: boolean }): void;
  runFacts(runId: string): RunFacts;
  checksPassed(runId: string): ReadonlyMap<string, boolean>;
  listReturns(runId: string): RunReturn[];
  addReturn(returned: RunReturn): void;
}

export interface RunRecords {
  readonly sessions: readonly Session[];
  readonly workflows: readonly OrchestratorRun[];
  readonly usage: ReadonlyMap<string, TokenCounts>;
  readonly models: ReadonlyMap<string, readonly string[]>;
  readonly tags: ReadonlyMap<string, readonly string[]>;
  readonly facts: ReadonlyMap<string, RunFacts>;
  readonly questions: ReadonlyMap<string, string>;
  readonly pull_requests: ReadonlyMap<string, RunPullRequest>;
}

export interface RunRepositoryPort {
  listRunRecords(query: RunQuery): RunRecords;
  getRunRecords(runId: string): RunRecords;
}

export interface RetentionRepositoryPort {
  pruneEventsBefore(cutoff: Time): void;
  expiredSessions(cutoff: Time): Session[];
  isLastInExpiredWorkspace(sessionId: string, cutoff: Time): boolean;
  compact(): void;
  autoBackup(): boolean;
  setAutoBackup(enabled: boolean): void;
  backupState(): { enabled: boolean; failure: string | null };
  setBackupFailure(failure: string | null): void;
}

export interface BackupPort {
  backupTo(file: string): Promise<void>;
}
