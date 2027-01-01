import { expect, it } from 'vitest';
import type { Artifact } from '../core/artifact.ts';
import { later } from '../core/time.ts';
import { ID, idOf, NOW } from '../test/samples.ts';
import { storedSession } from '../test/storedSession.ts';
import { SqliteArtifactRepository } from './artifacts.ts';

const artifact = (number: number, seconds: number): Artifact => ({
  id: idOf(number),
  session_id: ID,
  direction: 'agent_output',
  relative_path: 'report.txt',
  mime_type: 'text/plain',
  size_bytes: 5,
  created_at: later(NOW, seconds * 1000),
});

it('artifacts come back from the oldest to the newest', () => {
  const artifacts = new SqliteArtifactRepository(storedSession().database);
  const [newest, second, first] = [artifact(1, 9), artifact(3, 0), artifact(2, 0)];
  for (const each of [newest, second, first]) artifacts.addArtifact(each);
  expect(artifacts.listArtifacts(ID)).toEqual([first, second, newest]);
  expect(artifacts.listArtifacts(idOf(9))).toEqual([]);
});
