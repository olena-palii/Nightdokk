import fc from 'fast-check';
import { expect, it } from 'vitest';
import { EgressPolicy, egressPolicy, REGISTRY_HOSTS, remoteHost } from './egress.ts';

const manifestLists = fc.array(fc.constantFrom(...REGISTRY_HOSTS.keys(), 'README.md', 'Makefile'));
const hostNames = fc.stringMatching(/^[a-z0-9]([a-z0-9.-]{0,28}[a-z0-9])?$/);
const remotes = fc.constantFrom(
  (host: string) => `https://${host}/team/repo.git`,
  (host: string) => `ssh://git@${host}/repo.git`,
  (host: string) => `git@${host}:repo.git`,
);
const anyText = fc.string({ unit: 'binary' });
const anyRemote = fc.oneof(
  anyText,
  fc.tuple(fc.constantFrom('', 'https://', 'ssh://git@'), anyText, fc.constantFrom('', ':', '/r')).map((parts) => parts.join('')),
);

it('any remote gives a lowercase host or none', () => {
  fc.assert(
    fc.property(anyRemote, (url) => {
      const host = remoteHost(url);
      if (host !== null) expect([host, host === '', host.includes('/')]).toEqual([host.toLowerCase(), false, false]);
    }),
  );
});

it('a policy allows the provider and nothing it was not given', () => {
  fc.assert(
    fc.property(fc.array(hostNames), hostNames, remotes, manifestLists, (provider, git, remote, manifests) => {
      const registries = manifests.flatMap((name) => REGISTRY_HOSTS.get(name) ?? []);
      expect(egressPolicy(provider, remote(git), manifests).hosts).toEqual(new Set([...provider, git, ...registries]));
      expect(egressPolicy(provider, null, manifests).hosts).toEqual(new Set([...provider, ...registries]));
    }),
  );
});

it('the host of a remote is read in lowercase', () => {
  fc.assert(
    fc.property(hostNames, remotes, (git, remote) => {
      expect(remoteHost(remote(git.toUpperCase()))).toBe(git);
    }),
  );
});

it('any remote host is a name the policy accepts', () => {
  fc.assert(
    fc.property(anyRemote, (url) => {
      const host = remoteHost(url);
      if (host !== null) expect(new EgressPolicy([host]).hosts).toEqual(new Set([host]));
    }),
  );
});
