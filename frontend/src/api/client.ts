import type { paths } from './schema';
import type {
  BackupSettings,
  CreateSessionRequest,
  IssueDecision,
  NewInboxItem,
  NewIssue,
  RemoteAccessChange,
  SessionState,
  TagComparison,
  ThemeSettings,
} from './types';

type JsonBody<Response> = Response extends { content: { 'application/json': infer Body } } ? Body : never;
type Reply<Operation> = Operation extends { responses: infer Responses } ? JsonBody<Responses[keyof Responses & (200 | 201 | 202)]> : never;
type Get<Path extends keyof paths> = Reply<paths[Path]['get']>;
type Post<Path extends keyof paths> = Reply<paths[Path]['post']>;
type Delete<Path extends keyof paths> = Reply<paths[Path]['delete']>;
type Put<Path extends keyof paths> = Reply<paths[Path]['put']>;

type Timed<Body> = Promise<{ body: Body; at: number }>;

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function answered(path: string, init?: RequestInit): Promise<{ body: unknown; at: number }> {
  const response = await fetch(path, init);
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => undefined);
    const detail = typeof body === 'object' && body !== null && 'detail' in body ? body.detail : undefined;
    const message = Array.isArray(detail)
      ? detail
          .flatMap((issue: unknown) =>
            typeof issue === 'object' && issue !== null && 'msg' in issue && typeof issue.msg === 'string' ? [issue.msg] : [],
          )
          .join('; ')
      : typeof detail === 'string'
        ? detail
        : '';
    throw new ApiError(response.status, message || `Request failed (HTTP ${String(response.status)})`);
  }
  const body: unknown = await response.json();
  const sent = Date.parse(response.headers.get('date') ?? '');
  return { body, at: Number.isNaN(sent) ? Date.now() : sent };
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  return (await answered(path, init)).body as T;
}

function sessionPath(id: string) {
  return `/api/sessions/${encodeURIComponent(id)}`;
}

function runIssuesPath(runId: string) {
  return `/api/runs/${encodeURIComponent(runId)}/issues`;
}

function tagAnalytics(): Promise<string[]>;
function tagAnalytics(tags: string[]): Promise<TagComparison>;
function tagAnalytics(tags?: string[]): Promise<Get<'/api/analytics/tags'>> {
  const path = '/api/analytics/tags';
  return request<Get<'/api/analytics/tags'>>(tags === undefined ? path : `${path}?${new URLSearchParams({ tags: tags.join(',') })}`);
}

const RUNS_ON_A_PAGE = 500;

async function sessionRuns(signal: AbortSignal): Promise<Get<'/api/runs'>> {
  const all: Get<'/api/runs'> = [];
  let before = '';
  for (;;) {
    const page = await request<Get<'/api/runs'>>(`/api/runs?kind=session&limit=${String(RUNS_ON_A_PAGE)}${before}`, { signal });
    all.push(...page);
    const last = page.at(-1);
    if (last === undefined || page.length < RUNS_ON_A_PAGE) return all;
    before = `&before=${encodeURIComponent(last.id)}`;
  }
}

export const api = {
  tagAnalytics,
  health: () => request<Get<'/api/health'>>('/api/health'),
  backupSettings: (signal: AbortSignal) => request<Get<'/api/settings/backup'>>('/api/settings/backup', { signal }),
  changeBackupSettings: (body: BackupSettings) =>
    request<Put<'/api/settings/backup'>>('/api/settings/backup', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  themeSettings: () => request<Get<'/api/settings/theme'>>('/api/settings/theme'),
  changeThemeSettings: (body: ThemeSettings) =>
    request<Put<'/api/settings/theme'>>('/api/settings/theme', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  remoteAccess: (signal: AbortSignal) => request<Get<'/api/remote-access'>>('/api/remote-access', { signal }),
  changeRemoteAccess: (body: RemoteAccessChange) =>
    request<Put<'/api/remote-access'>>('/api/remote-access', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  connectDevice: () => request<Post<'/api/remote-access/links'>>('/api/remote-access/links', { method: 'POST' }),
  removeAllDevices: () => request<Delete<'/api/remote-access/devices'>>('/api/remote-access/devices', { method: 'DELETE' }),
  disconnectThisDevice: () =>
    request<Delete<'/api/remote-access/devices/current'>>('/api/remote-access/devices/current', { method: 'DELETE' }),
  runs: (signal: AbortSignal) => request<Get<'/api/runs'>>('/api/runs?kind=workflow&limit=500', { signal }),
  sessionRuns,
  askingSessionRuns: (signal: AbortSignal) =>
    request<Get<'/api/runs'>>(`/api/runs?kind=session&asking=true&limit=${String(RUNS_ON_A_PAGE)}`, { signal }),
  allSessions: (signal: AbortSignal) => request<Get<'/api/sessions'>>('/api/sessions', { signal }),
  run: (id: string, signal: AbortSignal) => request<Get<'/api/runs/{run_id}'>>(`/api/runs/${encodeURIComponent(id)}`, { signal }),
  startRun: (task: string, tags: readonly string[], key: string) =>
    request<Post<'/api/runs'>>('/api/runs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ task, tags, key }),
    }),
  approve: (runId: string, sessionId: string) =>
    request<Post<'/api/runs/{run_id}/approve'>>(`/api/runs/${encodeURIComponent(runId)}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id: sessionId }),
    }),
  answerPullRequest: (runId: string, commit: string, answer: 'checks/skip' | 'checks/again' | 'conflict/fix' | 'merge') =>
    request<Post<'/api/runs/{run_id}/checks/skip'>>(`/api/runs/${encodeURIComponent(runId)}/${answer}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ commit }),
    }),
  cancelRun: (runId: string) =>
    request<Post<'/api/runs/{run_id}/cancel'>>(`/api/runs/${encodeURIComponent(runId)}/cancel`, { method: 'POST' }),
  runResources: (runId: string, signal: AbortSignal) =>
    request<Get<'/api/runs/{run_id}/resources'>>(`/api/runs/${encodeURIComponent(runId)}/resources`, { signal }),
  runIssues: (runId: string, signal: AbortSignal) => request<Get<'/api/runs/{run_id}/issues'>>(runIssuesPath(runId), { signal }),
  addIssue: (runId: string, body: NewIssue) =>
    request<Post<'/api/runs/{run_id}/issues'>>(runIssuesPath(runId), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  decideIssue: (issueId: string, body: IssueDecision) =>
    request<Put<'/api/issues/{issue_id}/decision'>>(`/api/issues/${encodeURIComponent(issueId)}/decision`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  inbox: (signal: AbortSignal) => request<Get<'/api/inbox'>>('/api/inbox', { signal }),
  captureToInbox: (body: NewInboxItem) =>
    request<Post<'/api/inbox'>>('/api/inbox', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  dismissInboxItem: (id: string) => request<Delete<'/api/inbox/{item_id}'>>(`/api/inbox/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  updates: (signal: AbortSignal) => request<Get<'/api/updates'>>('/api/updates', { signal }),
  checkForUpdates: (signal: AbortSignal) => request<Post<'/api/updates/check'>>('/api/updates/check', { method: 'POST', signal }),
  installation: (signal: AbortSignal) => request<Get<'/api/updates/installation'>>('/api/updates/installation', { signal }),
  startUpdate: (signal: AbortSignal) => request<Post<'/api/updates/installation'>>('/api/updates/installation', { method: 'POST', signal }),
  nodes: (signal?: AbortSignal) => answered('/api/nodes', { signal: signal ?? null }) as Timed<Get<'/api/nodes'>>,
  signIns: (signal?: AbortSignal) => request<Get<'/api/sign-ins'>>('/api/sign-ins', { signal: signal ?? null }),
  trySignInAgain: (provider: string) =>
    request<Post<'/api/sign-ins/{provider}/try-again'>>(`/api/sign-ins/${encodeURIComponent(provider)}/try-again`, { method: 'POST' }),
  limits: (signal?: AbortSignal) => answered('/api/limits', { signal: signal ?? null }) as Timed<Get<'/api/limits'>>,
  projects: () => request<Get<'/api/projects'>>('/api/projects'),
  worktrees: (id: string) => request<Get<'/api/projects/{project_id}/worktrees'>>(`/api/projects/${encodeURIComponent(id)}/worktrees`),
  sessions: (filters: { project_id?: string; state?: SessionState; tag?: string } = {}) => {
    const query = new URLSearchParams(filters).toString();
    return request<Get<'/api/sessions'>>(query ? `/api/sessions?${query}` : '/api/sessions');
  },
  session: (id: string, signal: AbortSignal) => request<Get<'/api/sessions/{session_id}'>>(sessionPath(id), { signal }),
  createSession: (body: CreateSessionRequest) =>
    request<Post<'/api/sessions'>>('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  usage: (id: string) => request<Get<'/api/sessions/{session_id}/usage'>>(`${sessionPath(id)}/usage`),
  reply: (id: string, question: number, text: string, files: readonly File[]) => {
    const body = new FormData();
    body.append('question', String(question));
    body.append('text', text);
    for (const file of files) body.append('files', file);
    return request<Post<'/api/sessions/{session_id}/reply'>>(`${sessionPath(id)}/reply`, { method: 'POST', body });
  },
  cancel: (id: string) => request<Post<'/api/sessions/{session_id}/cancel'>>(`${sessionPath(id)}/cancel`, { method: 'POST' }),
  sessionFiles: (id: string, signal: AbortSignal) =>
    request<Get<'/api/sessions/{session_id}/files'>>(`${sessionPath(id)}/files`, { signal }),
  previewArchive: (id: string) => request<Get<'/api/sessions/{session_id}/archive'>>(`${sessionPath(id)}/archive`),
  archive: (id: string) => request<Post<'/api/sessions/{session_id}/archive'>>(`${sessionPath(id)}/archive`, { method: 'POST' }),
  artifacts: (id: string) => request<Get<'/api/sessions/{session_id}/artifacts'>>(`${sessionPath(id)}/artifacts`),
  artifactContentUrl: (id: string, artifactId: string) => `${sessionPath(id)}/artifacts/${encodeURIComponent(artifactId)}/content`,
  eventStream: (id: string) => new EventSource(`${sessionPath(id)}/events/stream`),
};
