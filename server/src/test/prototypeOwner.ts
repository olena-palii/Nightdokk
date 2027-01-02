import path from 'node:path';
import { argv, exit } from 'node:process';
import { SystemClock } from '../app/systemClock.ts';
import { ConsoleLog } from '../start/consoleLog.ts';
import { prototypeLinkCommand } from '../start/prototypeLink.ts';

const site = argv[2] ?? '';
const parts = { clock: new SystemClock(), log: new ConsoleLog(), address: () => Promise.resolve('127.0.0.1') };
exit(await prototypeLinkCommand(['--links', path.join(site, 'links.sock'), '--site', site], parts));
