import process from 'node:process';
import type { Log } from '../../core/log.ts';
import type { ClockPort } from '../../core/providers.ts';
import { DeviceRegistry } from '../connected-devices/registry.ts';
import { CLOSE_MS, openDoor } from '../device-gate/door.ts';
import { pagesIn, requireFolder } from '../network-site/pages.ts';

const END_SIGNALS = ['SIGINT', 'SIGTERM'] as const;
const NOT_SHARED = 'The prototype is not shared. Run npm run prototype:share first.';
const ALREADY_SHARED =
  'This worktree already shares its prototype. Stop that command first, or run npm run prototype:link for another link.';

const sharing = (link: string): string => `
Open this link on the tablet or phone, on the same home network. It works once:

  ${link}

A link for another device: npm run prototype:link
To end the access, stop this command.
`;

export interface LinkRequests {
  ask(): Promise<string | null>;
  open(newLink: () => string): Promise<{ close(): void }>;
  remove(): void;
}

export type WhenParentStops = (react: () => void) => void;

export interface PrototypeShare {
  readonly site: string;
  readonly address: string;
  readonly clock: ClockPort;
  readonly log: Log;
}

export async function askForLink(links: Pick<LinkRequests, 'ask'>): Promise<number> {
  const link = await links.ask();
  if (link === null) {
    console.error(NOT_SHARED);
    return 1;
  }
  console.log(link);
  return 0;
}

export async function sharePrototype(share: PrototypeShare, links: LinkRequests, whenParentStops: WhenParentStops): Promise<number> {
  if ((await links.ask()) !== null) {
    console.error(ALREADY_SHARED);
    return 1;
  }
  const { promise: stopped, resolve } = Promise.withResolvers<undefined>();
  const stop = (): void => resolve(undefined);
  for (const signal of END_SIGNALS) process.on(signal, stop);
  try {
    await serveUntil(stopped, share, links, () => whenParentStops(stop));
  } finally {
    for (const signal of END_SIGNALS) process.off(signal, stop);
  }
  return 0;
}

async function serveUntil(
  stopped: Promise<undefined>,
  { site, address, clock, log }: PrototypeShare,
  links: LinkRequests,
  onOpen: () => void,
): Promise<void> {
  requireFolder(site);
  const door = await openDoor(address, 0);
  let requests: { close(): void } | null = null;
  try {
    const gate = door.letIn({
      site: { fetch: pagesIn(() => [site]) },
      registry: new DeviceRegistry({ clock }),
      cookie: `nightdokk-prototype-${String(door.port)}`,
      ends: 'the site stops',
      log,
    });
    const newLink = (): string => `http://${address}:${String(door.port)}${gate.newLink()}`;
    requests = await links.open(newLink);
    onOpen();
    console.log(sharing(newLink()));
    await stopped;
  } finally {
    await door.close(CLOSE_MS);
    if (requests !== null) {
      requests.close();
      links.remove();
    }
  }
}
