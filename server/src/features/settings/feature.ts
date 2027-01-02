import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import { newRoutes } from '../../api/app.ts';
import { answer, INVALID_INPUT, jsonBody, named, operation } from '../../api/describe.ts';
import { httpErrors } from '../../api/errors.ts';
import { BackupFailedError } from '../../core/errors.ts';
import { read } from '../../core/model.ts';
import type { DailyBackups } from '../../database/backups.ts';
import type { SqliteThemeRepository } from './repository.ts';

const BackupSettings = named('BackupSettings', z.strictObject({ auto_backup: z.boolean() }));
const BackupState = named('BackupState', z.strictObject({ auto_backup: z.boolean(), failure: z.string().nullable() }));
const ThemeName = z
  .string()
  .regex(/^[a-z][a-z0-9-]*$/)
  .max(64);
const ThemeSettings = named('ThemeSettings', z.strictObject({ default_theme: ThemeName.nullable() }));

const backupSettings = createRoute({
  ...operation({ name: 'backup_settings', method: 'get', path: '/api/settings/backup' }),
  responses: { 200: answer(BackupState) },
});

const changeBackupSettings = createRoute({
  ...operation({ name: 'change_backup_settings', method: 'put', path: '/api/settings/backup' }),
  request: { body: jsonBody(BackupSettings) },
  responses: { 200: answer(BackupState), ...INVALID_INPUT },
});

const themeSettings = createRoute({
  ...operation({ name: 'theme_settings', method: 'get', path: '/api/settings/theme' }),
  responses: { 200: answer(ThemeSettings) },
});

const changeThemeSettings = createRoute({
  ...operation({ name: 'change_theme_settings', method: 'put', path: '/api/settings/theme' }),
  request: { body: jsonBody(ThemeSettings) },
  responses: { 200: answer(ThemeSettings), ...INVALID_INPUT },
});

export interface SettingsParts {
  readonly backups: Pick<DailyBackups, 'backupState' | 'setAutoBackup'>;
  readonly themes: SqliteThemeRepository;
}

export function settingsRoutes({ backups, themes }: SettingsParts): OpenAPIHono {
  const routes = newRoutes();
  const backup = (): z.output<typeof BackupState> => {
    const { enabled, failure } = backups.backupState();
    return { auto_backup: enabled, failure };
  };
  routes.openapi(backupSettings, (c) => c.json(backup(), 200));
  routes.openapi(changeBackupSettings, async (c) => {
    const { auto_backup } = c.req.valid('json');
    await httpErrors([[BackupFailedError, 503]], () => backups.setAutoBackup(auto_backup));
    return c.json(backup(), 200);
  });
  const theme = () => read(ThemeSettings, { default_theme: themes.defaultTheme() });
  routes.openapi(themeSettings, (c) => c.json(theme(), 200));
  routes.openapi(changeThemeSettings, (c) => {
    themes.setDefaultTheme(c.req.valid('json').default_theme);
    return c.json(theme(), 200);
  });
  return routes;
}
