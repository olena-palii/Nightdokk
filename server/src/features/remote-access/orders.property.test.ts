import fc from 'fast-check';
import { expect, it } from 'vitest';
import { sql } from '../../database/sql.ts';
import { type Computer, type ConnectedTablet, startComputer } from '../../test/remoteAccess.ts';

const ACTIONS = ['turn on', 'turn off', 'connect', 'new link', 'remove all', 'network A', 'network B', 'no network', 'try again'] as const;
type Action = (typeof ACTIONS)[number];
const TABLES = ['remote_access', 'connected_devices'];

interface Together {
  readonly together: readonly Action[];
  readonly fails: boolean;
}
type Step = Together | 'restart';

const together: fc.Arbitrary<Together> = fc.record({
  together: fc.uniqueArray(fc.constantFrom(...ACTIONS), { minLength: 1, maxLength: 3 }),
  fails: fc.boolean(),
});
const aStep: fc.Arbitrary<Step> = fc.oneof({ weight: 8, arbitrary: together }, { weight: 1, arbitrary: fc.constant<Step>('restart') });

async function connect(computer: Computer, tablets: Set<ConnectedTablet>): Promise<boolean> {
  if (computer.world.network !== '127.0.0.1') return false;
  const tablet = await computer.connect().catch(() => null);
  if (tablet !== null) tablets.add(tablet);
  return false;
}

async function removes(answer: Promise<{ status: number | undefined }>): Promise<boolean> {
  return (await answer).status === 200;
}

async function act(computer: Computer, action: Action, tablets: Set<ConnectedTablet>): Promise<boolean> {
  const networks: Partial<Record<Action, string | null>> = { 'network A': '127.0.0.1', 'network B': 'localhost', 'no network': null };
  if (action in networks) computer.world.network = networks[action] ?? null;
  if (action === 'try again') computer.pass('retry');
  if (action === 'turn on') await computer.change(true);
  if (action === 'new link') await computer.ask('POST', '/links');
  if (action === 'connect') return connect(computer, tablets);
  if (action === 'turn off') return removes(computer.change(false));
  return action === 'remove all' && removes(computer.ask('DELETE', '/devices'));
}

function breakWrites({ database }: Computer): () => void {
  for (const table of TABLES) {
    database.runScript(`CREATE TRIGGER full_${table} BEFORE DELETE ON ${table} BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
  }
  return () => {
    for (const table of TABLES) database.runScript(`DROP TRIGGER full_${table}`);
  };
}

const isLetIn = (tablet: ConnectedTablet): Promise<boolean> =>
  tablet.get('/').then(
    ({ text }) => text === 'the product',
    () => false,
  );

async function check(computer: Computer, tablets: Set<ConnectedTablet>, gone: Set<ConnectedTablet>): Promise<void> {
  const state = await computer.untilQuiet();
  const saved = computer.database.get(sql`SELECT address, port FROM remote_access`);
  const devices = computer.database.all(sql`SELECT id FROM connected_devices ORDER BY rowid`);
  expect(state.enabled).toBe(saved !== undefined);
  expect(state.devices.map(({ id }) => id)).toEqual(devices.map(({ id }) => id));
  for (const tablet of tablets) {
    if (saved?.address === '127.0.0.1' && saved.port === tablet.port) continue;
    tablets.delete(tablet);
    gone.add(tablet);
  }
  for (const tablet of gone) expect(await isLetIn(tablet)).toBe(false);
  if (state.available) for (const tablet of tablets) expect(await isLetIn(tablet)).toBe(true);
}

async function takeStep(computer: Computer, step: Step, tablets: Set<ConnectedTablet>, gone: Set<ConnectedTablet>): Promise<Computer> {
  if (step === 'restart') {
    await computer.stop();
    return startComputer({ network: computer.world.network }, computer.database);
  }
  const before = [...tablets];
  const repair = step.fails ? breakWrites(computer) : () => undefined;
  const removed = await Promise.all(step.together.map((action) => act(computer, action, tablets)));
  repair();
  if (removed.includes(true)) for (const tablet of before.filter((each) => tablets.delete(each))) gone.add(tablet);
  return computer;
}

it('a removed device never gets in again, and every other one stays, in any order of changes and failures', async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(aStep, { minLength: 4, maxLength: 10 }), async (steps) => {
      let computer = await startComputer();
      await computer.turnOn();
      const tablets = new Set([await computer.connect()]);
      const gone = new Set<ConnectedTablet>();
      for (const step of steps) {
        computer = await takeStep(computer, step, tablets, gone);
        await check(computer, tablets, gone);
      }
      await computer.stop();
    }),
    { numRuns: 20 },
  );
}, 60_000);
