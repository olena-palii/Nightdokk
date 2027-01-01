import type { components } from './schema';

type Schemas = components['schemas'];

export type SessionState = Schemas['SessionState'];
export type CreateSessionRequest = Schemas['CreateSessionRequest'];
export type BackupSettings = Schemas['BackupSettings'];
export type BackupState = Schemas['BackupState'];
export type ThemeSettings = Schemas['ThemeSettings'];
export type RemoteAccessChange = Schemas['RemoteAccessChange'];
export type NewIssue = Schemas['NewIssue'];
export type NewInboxItem = Schemas['NewInboxItem'];
export type IssueDecision = Schemas['Decision-Input'];
export type TagComparison = Schemas['TagAnalytics'][];

type SessionEventFrame = Schemas['DomainEvent'];
export type EventKind = SessionEventFrame['kind'];
export type EventPayloads = Schemas['EventPayloads'];
export type TruncatedPayload = Schemas['TruncatedPayload'];
export type SessionEvent = {
  [Kind in EventKind]: Omit<SessionEventFrame, 'kind' | 'payload_json'> & { kind: Kind; payload: EventPayloads[Kind] };
}[EventKind];
