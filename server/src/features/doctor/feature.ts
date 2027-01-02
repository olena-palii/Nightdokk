import type { HostProbe } from '../../core/host.ts';
import type { Time } from '../../core/time.ts';
import { databaseChecks, type StoredFiles } from '../doctor-database/databaseChecks.ts';
import { inspectDatabase } from '../doctor-database/probe.ts';
import { type DoctorSetup, examine, render } from './doctor.ts';

export interface DoctorCommand {
  readonly setup: DoctorSetup & StoredFiles;
  readonly now: () => Time;
  readonly asJson: boolean;
}

export async function runDoctor(host: HostProbe, { setup, now, asJson }: DoctorCommand): Promise<number> {
  const state = inspectDatabase(setup.database);
  const stored = databaseChecks(setup, state, now());
  const report = await examine(host, setup, stored);
  console.log(asJson ? JSON.stringify(report, null, 2) : render(report));
  return report.checks.some(({ status }) => status === 'fail') ? 1 : 0;
}
