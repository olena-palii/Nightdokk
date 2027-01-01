import { InvalidValueError } from './errors.ts';

const HOST_NAME = /^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/;

const NPM = ['registry.npmjs.org'];
const PYPI = ['pypi.org', 'files.pythonhosted.org'];

export const REGISTRY_HOSTS: ReadonlyMap<string, readonly string[]> = new Map([
  ['package.json', NPM],
  ['package-lock.json', NPM],
  ['npm-shrinkwrap.json', NPM],
  ['pnpm-lock.yaml', NPM],
  ['yarn.lock', [...NPM, 'registry.yarnpkg.com']],
  ['bun.lock', NPM],
  ['pyproject.toml', PYPI],
  ['uv.lock', PYPI],
  ['poetry.lock', PYPI],
  ['Pipfile', PYPI],
  ['requirements.txt', PYPI],
  ['setup.py', PYPI],
  ['Cargo.toml', ['crates.io', 'index.crates.io', 'static.crates.io']],
  ['go.mod', ['proxy.golang.org', 'sum.golang.org']],
  ['Gemfile', ['rubygems.org', 'index.rubygems.org']],
]);

const REMOTE_SCHEMES: ReadonlySet<string> = new Set(['https', 'http', 'ssh', 'git']);

const isHostName = (host: string): boolean => HOST_NAME.test(host);

export class EgressPolicy {
  readonly hosts: ReadonlySet<string>;
  constructor(hosts: Iterable<string>) {
    this.hosts = new Set(hosts);
    const invalid = [...this.hosts].filter((host) => !isHostName(host)).sort();
    if (invalid.length > 0) throw new InvalidValueError(`Not host names: ${invalid.join(', ')}`);
  }
}

export const registryHosts = (fileNames: Iterable<string>): ReadonlySet<string> =>
  new Set([...fileNames].flatMap((name) => REGISTRY_HOSTS.get(name) ?? []));

const hostAfterUser = (place: string): string | null => {
  const host = place.slice(place.lastIndexOf('@') + 1).toLowerCase();
  return isHostName(host) ? host : null;
};

const withoutLeadingSpace = (url: string): string => url.slice(Array.from(url).findIndex((character) => character > ' '));

const hidesSeparator = (place: string): boolean => /[/?#@:]/.test(place.replace(/[@:#?]/g, '').normalize('NFKC'));

function hostOfUrl(url: string): string | null {
  const found = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)/i.exec(withoutLeadingSpace(url).replace(/[\t\r\n]/g, ''));
  const [, scheme = '', place = ''] = found ?? [];
  if (!REMOTE_SCHEMES.has(scheme.toLowerCase()) || /[[\]]/.test(place) || hidesSeparator(place)) return null;
  return hostAfterUser(place.replace(/:[^@]*$/, ''));
}

export function remoteHost(url: string): string | null {
  if (url.includes('://')) return hostOfUrl(url);
  const end = url.indexOf(':');
  const userAndHost = url.slice(0, Math.max(end, 0));
  return userAndHost.includes('/') ? null : hostAfterUser(userAndHost);
}

export function egressPolicy(providerHosts: Iterable<string>, gitRemote: string | null, manifests: Iterable<string>): EgressPolicy {
  const gitHost = gitRemote === null ? null : remoteHost(gitRemote);
  return new EgressPolicy([...providerHosts, ...(gitHost === null ? [] : [gitHost]), ...registryHosts(manifests)]);
}
