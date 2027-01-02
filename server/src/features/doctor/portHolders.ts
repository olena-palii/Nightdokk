import { realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import type { HostProbe } from '../../core/host.ts';
import { strip } from '../../core/lines.ts';
import { type Check, passed, warning } from '../doctor-database/checks.ts';

const BACKEND_COMMAND = / -m (nightdokk|demo\.server)( |$)/;
const SERVER_COMMAND = /^(.*?[ /]main\.ts)(?! (?:doctor|prototype-link|update-kinds)(?: |$))(?: |$)/;
const SERVER_FILES = ['/server/src/start/main.ts', '/server/src/test/demo/main.ts'];
const FRONTEND_COMMAND = /node_modules\/\.bin\/vite( |$)/;
const SITE_COMMAND = /scripts\/run\.mjs start$/;

export type PortName = 'backend port' | 'frontend port';

interface Holder {
  readonly pid: string;
  readonly program: string;
  readonly checkout: string | null;
}

function isFolder(folder: string): boolean {
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- the working folder of a running process
    return statSync(folder).isDirectory();
  } catch {
    return false;
  }
}

function existingCheckout(folder: string): string | null {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the folder of a running process
  return isFolder(path.join(folder, 'backend/src/nightdokk')) ? realpathSync(folder) : null;
}

function serverCheckout(folder: string, command: string): string | null {
  const words = SERVER_COMMAND.exec(command)?.[1]?.split(' ') ?? [];
  for (let first = 1; first < words.length; first++) {
    const file = path.resolve(folder, words.slice(first).join(' '));
    const ending = SERVER_FILES.find((each) => file.endsWith(each));
    const checkout = ending === undefined ? null : existingCheckout(file.slice(0, -ending.length));
    if (checkout !== null) return checkout;
  }
  return null;
}

function checkoutAround(folder: string, name: PortName, command: string): string | null {
  const servesSite = name === 'frontend port' && SITE_COMMAND.test(command);
  const isKnown = servesSite || (name === 'backend port' ? BACKEND_COMMAND : FRONTEND_COMMAND).test(command);
  return isKnown ? existingCheckout(servesSite ? folder : path.dirname(folder)) : null;
}

async function checkoutOf(host: HostProbe, name: PortName, pid: string): Promise<string | null> {
  const command = strip((await host.run(['ps', '-p', pid, '-o', 'command='])).stdout);
  const listing = (await host.run(['lsof', '-a', '-p', pid, '-d', 'cwd', '-Fn'])).stdout;
  const folder = /^n(.*)$/m.exec(listing)?.[1];
  if (folder === undefined) return null;
  const server = name === 'backend port' ? serverCheckout(folder, command) : null;
  return server ?? checkoutAround(folder, name, command);
}

async function holdersOf(host: HostProbe, name: PortName, port: number): Promise<Holder[]> {
  const { stdout } = await host.run(['lsof', '-nP', `-iTCP:${String(port)}`, '-sTCP:LISTEN', '-Fpc']);
  const programs = new Map([...stdout.matchAll(/^p(\d+)\nc(.*)$/gm)].map(([, pid = '', program = '']) => [pid, program]));
  const holders: Holder[] = [];
  for (const [pid, program] of programs) holders.push({ pid, program, checkout: await checkoutOf(host, name, pid) });
  return holders;
}

export async function checkPort(host: HostProbe, repository: string, name: PortName, port: number): Promise<Check> {
  const shown = String(port);
  if (!(await host.isListening(port))) return passed(name, `${shown} is free`);
  const holders = await holdersOf(host, name, port);
  if (holders.length === 0) {
    return warning(name, {
      message: `${shown} is taken by a process that cannot be named`,
      fix: `find it with \`sudo lsof -iTCP:${shown} -sTCP:LISTEN\`; lsof must be installed`,
    });
  }
  const others = holders.filter(({ checkout }) => checkout === null);
  if (others.length > 0) {
    return warning(name, {
      message: `${shown} is held by ${others.map(({ program, pid }) => `${program} (pid ${pid})`).join(', ')}`,
      fix: `stop it with \`kill ${others.map(({ pid }) => pid).join(' ')}\`, or Nightdokk starts on another port`,
    });
  }
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the folder of our own code
  const own = realpathSync(repository);
  const foreign = holders.filter(({ checkout }) => checkout !== own);
  if (foreign.length > 0) {
    const listed = foreign.map(({ checkout, pid }) => `${String(checkout)} (pid ${pid})`).join(', ');
    return warning(name, {
      message: `${shown} is held by Nightdokk from another checkout: ${listed}`,
      fix: 'stop that copy, or Nightdokk starts on another port if their databases differ',
    });
  }
  return passed(name, `${shown} is held by Nightdokk`);
}
