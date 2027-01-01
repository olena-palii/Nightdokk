import { createApi } from '../api/app.ts';
import { apiDocument } from '../api/document.ts';
import { healthRoutes } from '../api/health.ts';
import { sessionRoutes } from '../api/sessions.ts';
import { EventPayloads } from '../api/sessionSchemas.ts';

const nothing = new Proxy(
  {},
  {
    get: (_parts, name) => {
      throw new Error(`The description of the API needs no working parts, but something read ${String(name)}`);
    },
  },
) as never;

const app = createApi({
  startId: '',
  log: nothing,
  routes: [healthRoutes(nothing), sessionRoutes({ sessions: nothing, events: nothing, starts: nothing, actions: nothing, log: nothing })],
});

console.log(JSON.stringify(apiDocument(app, { title: 'Nightdokk Control Plane', version: '0.1.0' }, [EventPayloads])));
