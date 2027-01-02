import path from 'node:path';
import { argv, exit } from 'node:process';
import { timeOf } from '../core/time.ts';
import { sharePrototype } from '../features/prototype-link/feature.ts';
import { LinkSocket, whenStdinCloses } from '../features/prototype-link/linkSocket.ts';

const site = argv[2] ?? '';
const clock = { now: () => timeOf(new Date()) };
const log = { info: console.info, warning: console.warn, error: console.error };
const links = new LinkSocket(path.join(site, 'links.sock'));
exit(await sharePrototype({ site, address: '127.0.0.1', clock, log }, links, whenStdinCloses));
