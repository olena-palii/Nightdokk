import path from 'node:path';
import { expect, it } from 'vitest';
import { DailyBackups } from '../../database/backups.ts';
import { Database } from '../../database/database.ts';
import { SqliteRetentionRepository } from '../../database/retention.ts';
import { sql } from '../../database/sql.ts';
import { namesIn, putFileInPlaceOf } from '../../test/backupFolder.ts';
import { featureApi } from '../../test/featureApi.ts';
import { NOW } from '../../test/samples.ts';
import { emptyDatabase, temporaryFolder } from '../../test/storedSession.ts';
import { settingsRoutes } from './feature.ts';
import { SqliteThemeRepository } from './repository.ts';

const BACKUP = '/api/settings/backup';
const THEME = '/api/settings/theme';
const DAILY = 'daily-2026-12-11.db';
const WEEKLY = 'weekly-2026-W50.db';
const log = { info: () => undefined, warning: () => undefined, error: () => undefined };
const saved = (body: object) => ({ status: 200, body });

function started(root: string) {
  const database = emptyDatabase(path.join(root, 'test.db'));
  const folder = path.join(root, 'backups');
  const backups = new DailyBackups(new SqliteRetentionRepository(database, log), folder, () => NOW);
  const ask = featureApi(settingsRoutes({ backups, themes: new SqliteThemeRepository(database) }));
  return { database, folder, ask, turn: (auto_backup: unknown) => ask('PUT', BACKUP, { auto_backup }) };
}

function themeIn(file: string): unknown {
  const copy = new Database(file);
  try {
    return new SqliteThemeRepository(copy).defaultTheme();
  } finally {
    copy.close();
  }
}

it('backups are on from the start, and off stays after a restart', async () => {
  const root = temporaryFolder();
  const { ask, turn } = started(root);
  expect(await ask('GET', BACKUP)).toEqual(saved({ auto_backup: true, failure: null }));
  expect(await turn(false)).toEqual(saved({ auto_backup: false, failure: null }));
  expect(namesIn(root)).not.toContain('backups');
  expect(await started(root).ask('GET', BACKUP)).toEqual(saved({ auto_backup: false, failure: null }));
});

it('turning backups on makes copies at once, and turning them off keeps these', async () => {
  const root = temporaryFolder();
  const { folder, turn } = started(root);
  await turn(false);
  expect(await turn(true)).toEqual(saved({ auto_backup: true, failure: null }));
  expect(namesIn(folder)).toEqual([DAILY, WEEKLY]);
  expect(await started(root).ask('GET', BACKUP)).toEqual(saved({ auto_backup: true, failure: null }));
  expect(await turn(false)).toEqual(saved({ auto_backup: false, failure: null }));
  expect(namesIn(folder)).toEqual([DAILY, WEEKLY]);
});

it('turning backups on again on the same day copies what changed meanwhile', async () => {
  const { ask, folder, turn } = started(temporaryFolder());
  await turn(true);
  await turn(false);
  await ask('PUT', THEME, { default_theme: 'signal' });
  await turn(true);
  expect(themeIn(path.join(folder, DAILY))).toBe('signal');
  expect(themeIn(path.join(folder, WEEKLY))).toBeNull();
});

it('a setting that is not a yes or no is refused', async () => {
  const { ask, turn } = started(temporaryFolder());
  expect((await turn('yes')).status).toBe(422);
  expect((await ask('PUT', BACKUP, { auto_backup: false, failure: null })).status).toBe(422);
  expect(await ask('GET', BACKUP)).toEqual(saved({ auto_backup: true, failure: null }));
});

const noFolder = ({ folder }: ReturnType<typeof started>): void => putFileInPlaceOf(folder);
const damage = ({ database }: ReturnType<typeof started>): void =>
  database.runScript(`
    CREATE TABLE damaged (value INTEGER CHECK (value > 0));
    PRAGMA ignore_check_constraints = ON;
    INSERT INTO damaged VALUES (-1);
  `);

it.each([
  ['backup folder', noFolder],
  ['quick_check', damage],
])('backups stay off when the first copy fails, and the answer names the %s', async (reason, happens) => {
  const settings = started(temporaryFolder());
  await settings.turn(false);
  happens(settings);
  const refused = await settings.turn(true);
  expect(refused).toEqual({ status: 503, body: { detail: expect.stringContaining(reason) as string } });
  const { detail } = refused.body as { detail: string };
  expect(await settings.ask('GET', BACKUP)).toEqual(saved({ auto_backup: false, failure: detail }));
});

it('there is no default theme until one is saved, and it stays after a restart', async () => {
  const root = temporaryFolder();
  const { ask } = started(root);
  expect(await ask('GET', THEME)).toEqual(saved({ default_theme: null }));
  expect(await ask('PUT', THEME, { default_theme: 'signal' })).toEqual(saved({ default_theme: 'signal' }));
  const restarted = started(root).ask;
  expect(await restarted('GET', THEME)).toEqual(saved({ default_theme: 'signal' }));
  expect(await restarted('GET', BACKUP)).toEqual(saved({ auto_backup: true, failure: null }));
  expect(await ask('PUT', THEME, { default_theme: null })).toEqual(saved({ default_theme: null }));
});

it.each(['', 'Shift log', 'signal\n', 'a'.repeat(65), 3, undefined])('the default theme %j is refused', async (default_theme) => {
  const { ask } = started(temporaryFolder());
  expect((await ask('PUT', THEME, { default_theme })).status).toBe(422);
  expect(await ask('GET', THEME)).toEqual(saved({ default_theme: null }));
});

it('a saved theme that is not a theme name is not shown', async () => {
  const { ask, database } = started(temporaryFolder());
  database.run(sql`UPDATE settings SET default_theme = 'Shift log'`);
  expect(await ask('GET', THEME)).toEqual({ status: 500, body: 'Internal Server Error' });
});

it('lost settings fail instead of counting as no theme', () => {
  const { database } = started(temporaryFolder());
  database.run(sql`DELETE FROM settings`);
  expect(() => new SqliteThemeRepository(database).defaultTheme()).toThrow('The database has lost its settings');
});
