import type { OpenAPIHono } from '@hono/zod-openapi';
import { catalogRoutes } from '../api/catalog.ts';
import { healthRoutes } from '../api/health.ts';
import { projectRoutes } from '../api/projects.ts';
import { runRoutes } from '../api/runs.ts';
import { sessionReadingRoutes } from '../api/sessionReading.ts';
import { sessionRoutes } from '../api/sessions.ts';
import type { ProjectService } from '../app/projectService.ts';
import type { FeatureFlags } from '../core/flags.ts';
import type { Log } from '../core/log.ts';
import type { ClockPort } from '../core/providers.ts';
import type { DailyBackups } from '../database/backups.ts';
import type { Database } from '../database/database.ts';
import { analyticsRoutes } from '../features/analytics/feature.ts';
import { SqliteAnalyticsRepository } from '../features/analytics/repository.ts';
import { AnalyticsService } from '../features/analytics/service.ts';
import { issueRoutes } from '../features/issues/feature.ts';
import { SqliteIssueRepository } from '../features/issues/repository.ts';
import { IssueService } from '../features/issues/service.ts';
import { requestAnswerRoutes } from '../features/request-answers/feature.ts';
import { SqliteRequestAnswersRepository } from '../features/request-answers/repository.ts';
import { RequestAnswers } from '../features/request-answers/requestAnswers.ts';
import { resourceUsageRoutes } from '../features/resource-usage/feature.ts';
import type { ResourceUsage } from '../features/resource-usage/resourceUsage.ts';
import { settingsRoutes } from '../features/settings/feature.ts';
import { SqliteThemeRepository } from '../features/settings/repository.ts';
import type { Records } from './records.ts';
import type { JoinedRuns } from './runs.ts';
import type { JoinedSessions } from './sessions.ts';

const VERSION = '0.1.0';

interface RouteNeeds {
  readonly database: Database;
  readonly records: Records;
  readonly sessions: JoinedSessions;
  readonly runs: JoinedRuns;
  readonly projects: ProjectService;
  readonly backups: DailyBackups;
  readonly resourceUsage: ResourceUsage;
  readonly flags: FeatureFlags;
  readonly clock: ClockPort;
  readonly log: Log;
}

export function routesOf(needs: RouteNeeds): OpenAPIHono[] {
  const { database, records, sessions, runs, projects, backups, resourceUsage, flags, clock, log } = needs;
  return [
    healthRoutes({ version: VERSION, flags: { ...flags } }),
    catalogRoutes({ ...records, signIns: sessions.signIns }),
    projectRoutes({ actions: projects, projects: records.projects, worktrees: projects }),
    runRoutes({ runs: runs.service, nodes: records.nodes, states: sessions.nodes, actions: runs.actions }),
    requestAnswerRoutes(new RequestAnswers(new SqliteRequestAnswersRepository(database), clock)),
    sessionReadingRoutes({ ...records, usage: runs.service, files: sessions.requests, log }),
    sessionRoutes({ ...records, starts: sessions.starts, actions: sessions.requests, log }),
    issueRoutes(new IssueService(new SqliteIssueRepository(database), clock)),
    analyticsRoutes(new AnalyticsService(new SqliteAnalyticsRepository(database))),
    resourceUsageRoutes(resourceUsage),
    settingsRoutes({ backups, themes: new SqliteThemeRepository(database) }),
  ];
}
