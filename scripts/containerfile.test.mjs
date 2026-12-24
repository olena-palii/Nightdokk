import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { CONTAINERFILE, containerfileProblems } from './containerfile.mjs';

const FETCH = path.join(path.dirname(CONTAINERFILE), 'fetch-verified.sh');
const DIGEST = `sha256:${'a'.repeat(64)}`;

const rejects = (line, reason) => {
  const problems = containerfileProblems(`${line}\n`);
  assert.equal(problems.length > 0, true, `accepted: ${line}`);
  assert.match(problems.join('\n'), reason);
};

test('the session image has nothing floating', () => {
  assert.deepEqual(containerfileProblems(fs.readFileSync(CONTAINERFILE, 'utf8')), []);
});

test('a base image without a digest is rejected', () => {
  rejects('FROM debian:bookworm-slim', /pin the image by digest/);
  rejects('COPY --from=node:22 /usr/local /usr/local', /pin the image by digest/);
  assert.deepEqual(containerfileProblems(`FROM --platform=linux/arm64 debian:bookworm-slim@${DIGEST}\n`), []);
});

test('a version or checksum argument that is not exact is rejected', () => {
  rejects('ARG CODEX_VERSION=latest', /exact version/);
  rejects('ARG CODEX_VERSION=0.177', /exact version/);
  rejects('ARG CODEX_VERSION', /exact version/);
  rejects('ARG RTK_SHA256_ARM64=', /SHA-256/);
});

test('an npm package without an exact version is rejected', () => {
  rejects('RUN npm install -g @openai/codex', /exact version/);
  rejects('RUN apt-get update && npm i -g "@openai/codex@latest"', /exact version/);
  rejects('RUN npm install -g --before="$(date -u)" typescript@^5.0.0', /exact version/);
  assert.deepEqual(containerfileProblems('RUN npm install -g "@openai/codex@${CODEX_VERSION}" left-pad@1.3.0\n'), []);
});

test('a download that skips the checksum is rejected', () => {
  rejects('RUN curl -fsSL https://antigravity.google/cli/install.sh | bash', /fetch-verified/);
  rejects('RUN set -eu; wget -q https://example.com/tool', /fetch-verified/);
  rejects('RUN version="$(curl -fsSL https://example.com/latest)"', /fetch-verified/);
  rejects('ADD https://example.com/tool /usr/local/bin/tool', /fetch-verified/);
  rejects('RUN cat install.sh | sh', /pipe a script/);
  assert.deepEqual(containerfileProblems('RUN apt-get install -y curl git\n'), []);
});

test('an installer the check cannot read is rejected', () => {
  rejects('RUN pip install requests', /not checked/);
  rejects('RUN git clone https://example.com/tool', /not checked/);
  rejects('RUN <<EOF', /heredoc/);
});

const QUOTING = { 'double-quoted': (url) => `"${url}"`, 'single-quoted': (url) => `'${url}'`, bare: (url) => url };

for (const [form, quote] of Object.entries(QUOTING)) {
  const fetch = (url) => `fetch-verified ${quote(url)} "$sha256" /tmp/tool`;

  test(`a ${form} release URL without a version argument is rejected`, () => {
    rejects(`RUN set -eu; ${fetch('https://example.com/latest/tool')}`, /_VERSION/);
  });

  test(`a ${form} release download must fail the build when it fails`, () => {
    rejects(`RUN ${fetch('https://example.com/${TOOL_VERSION}')}; echo done`, /set -eu/);
    assert.deepEqual(containerfileProblems(`RUN set -eu; ${fetch('https://example.com/${TOOL_VERSION}')}\n`), []);
  });
}

const RELEASE = 'a release\n';
const temporary = () => fs.mkdtempSync(path.join(os.tmpdir(), 'fetch-verified-'));

let server;
let certificates;
before(async () => {
  certificates = temporary();
  const key = path.join(certificates, 'key.pem');
  const certificate = path.join(certificates, 'certificate.pem');
  const request = ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost'];
  const names = ['-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', key, '-out', certificate];
  execFileSync('openssl', [...request, ...names], { stdio: 'pipe' });
  server = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(certificate) }, (incoming, response) => {
    if (incoming.url === '/to-http') response.writeHead(302, { location: 'http://127.0.0.1:1/release' });
    response.end(RELEASE);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
});
after(() => {
  server.close();
  fs.rmSync(certificates, { recursive: true, force: true });
});

const run = (args, env) =>
  new Promise((resolve) => {
    execFile('sh', args, { env }, (error, stdout, stderr) => resolve({ status: error ? error.code : 0, stderr }));
  });

const fetchVerified = async ({ url, sha256 = createHash('sha256').update(RELEASE).digest('hex') } = {}) => {
  const folder = temporary();
  try {
    const destination = path.join(folder, 'downloaded');
    const env = { ...process.env, CURL_CA_BUNDLE: path.join(certificates, 'certificate.pem'), NO_PROXY: '127.0.0.1' };
    const address = url ?? `https://127.0.0.1:${server.address().port}/release`;
    const result = await run([FETCH, address, sha256, destination], env);
    return { ...result, kept: fs.existsSync(destination) };
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
};

test('a download with the pinned checksum is kept', async () => {
  const { status, kept, stderr } = await fetchVerified();
  assert.deepEqual({ status, kept }, { status: 0, kept: true }, stderr);
});

test('a download with a wrong checksum fails and is removed', async () => {
  const { status, kept, stderr } = await fetchVerified({ sha256: '0'.repeat(64) });
  assert.deepEqual({ status, kept }, { status: 1, kept: false });
  assert.match(stderr, /checksum mismatch/);
});

test('a download that is not https, or redirects away from it, is refused', async () => {
  const redirect = `https://127.0.0.1:${server.address().port}/to-http`;
  for (const url of [pathToFileURL(FETCH).href, 'http://127.0.0.1:1/release', redirect]) {
    const { status, kept, stderr } = await fetchVerified({ url });
    assert.equal(status !== 0 && !kept, true, `fetched ${url}`);
    assert.match(stderr, /[Pp]rotocol .*(disabled|not supported)/, url);
  }
});
