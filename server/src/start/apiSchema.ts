import { createApi } from '../api/app.ts';
import { catalogRoutes } from '../api/catalog.ts';
import { apiDocument } from '../api/document.ts';
import { healthRoutes } from '../api/health.ts';
import { projectRoutes } from '../api/projects.ts';
import { runRoutes } from '../api/runs.ts';
import { sessionReadingRoutes } from '../api/sessionReading.ts';
import { sessionRoutes } from '../api/sessions.ts';
import { remoteAccessRoutes } from '../features/remote-access/feature.ts';
import { EventPayloads } from '../api/sessionSchemas.ts';
import { installationRoutes } from '../features/installation/feature.ts';
import { updateRoutes } from '../features/updates/feature.ts';
import { requestAnswerRoutes } from '../features/request-answers/feature.ts';

const nothing = {} as never;

const app = createApi({
  startId: '',
  log: nothing,
  routes: [
    healthRoutes(nothing),
    catalogRoutes(nothing),
    projectRoutes(nothing),
    runRoutes(nothing),
    requestAnswerRoutes(nothing),
    sessionReadingRoutes(nothing),
    sessionRoutes(nothing),
    remoteAccessRoutes(nothing),
    updateRoutes(nothing),
    installationRoutes(nothing),
  ],
});

console.log(JSON.stringify(apiDocument(app, { title: 'Nightdokk Control Plane', version: '0.1.0' }, [EventPayloads])));
