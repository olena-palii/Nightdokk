import path from 'node:path';
import { parseArgs } from 'node:util';
import type { ClockPort } from '../core/providers.ts';
import type { Log } from '../core/log.ts';
import { homeAddress, NoHomeNetworkError } from '../features/network-site/homeAddress.ts';
import { askForLink, sharePrototype } from '../features/prototype-link/feature.ts';
import { LinkSocket, whenStdinCloses } from '../features/prototype-link/linkSocket.ts';
import { withOptions } from './withOptions.ts';

const USAGE = 'Usage: prototype-link --links <file> [--site <folder>]';

interface LinkOptions {
  readonly links: string;
  readonly site?: string | undefined;
}

interface LinkParts {
  readonly clock: ClockPort;
  readonly log: Log;
  readonly address?: () => Promise<string>;
}

function readOptions(args: readonly string[]): LinkOptions {
  const { values } = parseArgs({ args: [...args], options: { links: { type: 'string' }, site: { type: 'string' } } });
  if (values.links === undefined) throw new TypeError('--links needs a file');
  return { links: path.resolve(values.links), site: values.site === undefined ? undefined : path.resolve(values.site) };
}

async function answerOrShare({ links: file, site }: LinkOptions, { clock, log, address = homeAddress }: LinkParts): Promise<number> {
  const links = new LinkSocket(file);
  if (site === undefined) return askForLink(links);
  let home: string;
  try {
    home = await address();
  } catch (error) {
    if (!(error instanceof NoHomeNetworkError)) throw error;
    console.error(`Cannot share the prototype. ${error.message}.`);
    return 1;
  }
  return sharePrototype({ site, address: home, clock, log }, links, whenStdinCloses);
}

export const prototypeLinkCommand = (args: readonly string[], parts: LinkParts): Promise<number> =>
  withOptions(
    USAGE,
    () => readOptions(args),
    (options) => answerOrShare(options, parts),
  );
