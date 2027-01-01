import { expect, it } from 'vitest';
import { EgressPolicy, egressPolicy, registryHosts, remoteHost } from './egress.ts';

it('registries come from the manifests a repository has', () => {
  expect(registryHosts(['README.md', 'constructor'])).toEqual(new Set());
  expect(registryHosts(['package.json', 'uv.lock'])).toEqual(new Set(['registry.npmjs.org', 'pypi.org', 'files.pythonhosted.org']));
  expect(registryHosts(['yarn.lock'])).toEqual(new Set(['registry.npmjs.org', 'registry.yarnpkg.com']));
});

it.each([
  ['https://github.com/olena/nightdokk.git', 'github.com'],
  ['https://token@GitLab.example.com:8443/group/repo', 'gitlab.example.com'],
  ['git@github.com:olena/nightdokk.git', 'github.com'],
  ['ssh://git@bitbucket.org/team/repo.git', 'bitbucket.org'],
  ['https://user:pass@github.com/r.git', 'github.com'],
  ['https://evil.example@github.com?x=@other.example', 'github.com'],
  [' \nHTTPS://github.com', 'github.com'],
  ['https://a\u2100b@github.com/r', null],
  ['ftp://github.com/r', null],
  ['github.com', null],
  ['/Users/me/repo', null],
  ['../sibling', null],
  ['file:///srv/repo.git', null],
])('the git host comes from the remote', (url, host) => {
  expect(remoteHost(url)).toBe(host);
});

it('a policy joins the provider git host and registries', () => {
  const policy = egressPolicy(['api.test'], 'git@github.com:a/b.git', ['go.mod']);
  expect(policy.hosts).toEqual(new Set(['api.test', 'github.com', 'proxy.golang.org', 'sum.golang.org']));
  expect(egressPolicy(['api.test'], null, []).hosts).toEqual(new Set(['api.test']));
});

it.each(['git@my_gitlab:g/r.git', 'https://[2001:db8::1]/r.git', 'https://-bad.example/r'])(
  'a remote without a host name allows no git host',
  (url) => {
    expect(remoteHost(url)).toBeNull();
    expect(egressPolicy(['api.test'], url, []).hosts).toEqual(new Set(['api.test']));
  },
);

it.each(['invalid host', 'under_score.test', '::1', ''])('a policy refuses anything but host names', (host) => {
  expect(() => new EgressPolicy(['api.test', host])).toThrow(`Not host names: ${host}`);
});
