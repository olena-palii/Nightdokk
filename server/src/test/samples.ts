import type { z } from 'zod';
import { create } from '../core/model.ts';
import { Session } from '../core/session.ts';
import { type Time, timeOf } from '../core/time.ts';
import type { OrchestratorRun } from '../core/run.ts';

export const NOW: Time = timeOf(new Date('2026-12-11T12:00:00Z'));
export const idOf = (number: number): string => `00000000-0000-0000-0000-${String(number).padStart(12, '0')}`;
export const ID = idOf(1);

export const sessionFields: z.input<typeof Session> = {
  id: ID,
  node_id: ID,
  project_id: ID,
  snapshot_id: ID,
  title: 'Session',
  provider: 'codex',
  agent: 'coder',
  mode: 'autonomous',
  state: 'queued',
  source_ref: 'main',
  branch_name: `nightdokk/${ID}`,
  created_at: NOW,
  updated_at: NOW,
};

export const aSession = (fields: Partial<z.input<typeof Session>> = {}): Session => create(Session, { ...sessionFields, ...fields });

export const runFields: z.input<typeof OrchestratorRun> = {
  id: ID,
  project_id: ID,
  node_id: ID,
  snapshot_id: ID,
  name: 'Workflow',
  current_step_id: 'step',
  state: 'queued',
  created_at: NOW,
  updated_at: NOW,
};
