import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { freePort } from './ports.mjs';
import { buildPages, Site } from './site.mjs';

const pagesOf = (texts) => new Map(Object.entries(texts).map(([url, text]) => [url, { body: Buffer.from(text), type: 'text/html' }]));

async function listening(context, answer, wanted = 0) {
  const server = createServer(answer);
  server.listen(wanted, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  const close = () => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  };
  context.after(close);
  return { port, close };
}

async function opened(context, backendPort, texts = { '/index.html': 'home' }) {
  const site = new Site(backendPort);
  site.show(pagesOf(texts));
  const port = await site.open(await freePort());
  context.after(() => site.close());
  return { site, port, url: `http://localhost:${port}` };
}

function send(port, { method = 'GET', url = '/', headers = {}, address = '127.0.0.1' }) {
  return new Promise((resolve, reject) => {
    const asked = request({ host: address, port, method, path: url, headers, agent: false }, async (answer) => {
      resolve({ status: answer.statusCode, text: (await answer.toArray()).join('') });
    });
    asked.on('error', reject).end();
  });
}

test('the pages of a build stay in memory, and its folder is removed', async (context) => {
  const code = mkdtempSync(path.join(tmpdir(), 'nightdokk-code-'));
  context.after(() => rmSync(code, { recursive: true, force: true }));
  mkdirSync(path.join(code, 'frontend/node_modules/vite/bin'), { recursive: true });
  writeFileSync(path.join(code, 'frontend/node_modules/vite/bin/vite.js'), '');
  let built;
  const vite = async (_file, args, { cwd }) => {
    assert.equal(cwd, path.join(code, 'frontend'));
    built = args[args.indexOf('--outDir') + 1];
    mkdirSync(path.join(built, 'assets'));
    writeFileSync(path.join(built, 'index.html'), 'home');
    writeFileSync(path.join(built, 'assets/app-1.js'), 'code');
    return '';
  };
  const pages = await buildPages(code, vite);
  assert.deepEqual([...pages].map(([url, { body, type }]) => [url, body.toString(), type]).sort(), [
    ['/assets/app-1.js', 'code', 'text/javascript; charset=utf-8'],
    ['/index.html', 'home', 'text/html; charset=utf-8'],
  ]);
  assert.equal(existsSync(built), false);
  assert.equal(await buildPages(code, async () => null), null);
});

test('without an installed frontend there are no pages', async () => {
  assert.equal(await buildPages('/no/such/code', assert.fail), null);
});

test('pages are served until others are shown, and a missing one is not found', async (context) => {
  const { site, url } = await opened(context, 1, { '/index.html': 'home', '/prototype.html': 'prototype' });
  const text = async (address) => (await fetch(`${url}${address}`)).text();
  assert.equal(await text('/'), 'home');
  assert.equal(await text('/prototype.html?theme=dark'), 'prototype');
  assert.equal((await fetch(`${url}/../package.json`)).status, 404);
  assert.equal((await fetch(url, { method: 'POST' })).status, 405);

  site.show(pagesOf({ '/index.html': 'new home' }));
  assert.equal(await text('/'), 'new home');
});

test('both loopback addresses answer, and a port taken on one of them is left alone', async (context) => {
  const taken = await listening(context, (_, answer) => answer.end('other'));
  const site = new Site(1);
  site.show(pagesOf({ '/index.html': 'home' }));
  context.after(() => site.close());
  const port = await site.open(taken.port);
  assert.ok(port > taken.port);
  assert.equal((await send(port, { address: '127.0.0.1', headers: { host: `localhost:${port}` } })).text, 'home');
  const other = await send(taken.port, {});
  assert.equal(other.text, 'other');
});

test('the backend learns who asked, under which name, and through whom', async (context) => {
  const seen = [];
  const backend = await listening(context, async (asked, answer) => {
    const body = (await asked.toArray()).join('');
    seen.push({ method: asked.method, url: asked.url, headers: asked.headers, body });
    answer.writeHead(201, { 'Set-Cookie': ['a=1', 'b=2'] }).end('made');
  });
  const { url } = await opened(context, backend.port);
  const headers = { Origin: url, 'X-Forwarded-For': '203.0.113.5' };
  const answer = await fetch(`${url}/api/runs?all=1`, { method: 'POST', body: 'text', headers });

  assert.equal(answer.status, 201);
  assert.equal(await answer.text(), 'made');
  assert.deepEqual(answer.headers.getSetCookie(), ['a=1', 'b=2']);
  const [{ method, url: address, headers: got, body }] = seen;
  assert.deepEqual([method, address, body], ['POST', '/api/runs?all=1', 'text']);
  assert.equal(got.host, new URL(url).host);
  assert.equal(got.origin, url);
  assert.match(got['x-forwarded-for'], /^203\.0\.113\.5,(127\.0\.0\.1|::1)$/);
});

test('a request for another name is refused, for pages and for the API', async (context) => {
  const backend = await listening(context, () => assert.fail('it reached the backend'));
  const { port } = await opened(context, backend.port);
  for (const host of ['evil.test', `localhost.evil.test:${port}`, '192.168.1.20:5173']) {
    for (const url of ['/', '/api/health']) {
      assert.equal((await send(port, { url, headers: { host } })).status, 403);
    }
  }
});

test('a live stream arrives as it is written, and ends at the backend when the page goes', async (context) => {
  const gone = Promise.withResolvers();
  const backend = await listening(context, (_, answer) => {
    answer.writeHead(200, { 'Content-Type': 'text/event-stream' }).write('data: 1\n\n');
    answer.on('close', gone.resolve);
  });
  const { url } = await opened(context, backend.port);
  const page = new AbortController();
  const answer = await fetch(`${url}/api/events`, { signal: page.signal });
  const { value } = await answer.body.getReader().read();
  assert.equal(Buffer.from(value).toString(), 'data: 1\n\n');
  page.abort();
  await gone.promise;
});

test('while the backend is away the pages stay and the API drops the connection', async (context) => {
  const backend = await listening(context, (_, answer) => answer.end('ok'));
  const { url } = await opened(context, backend.port);
  assert.equal(await (await fetch(`${url}/api/health`)).text(), 'ok');
  await backend.close();
  await assert.rejects(fetch(`${url}/api/health`), TypeError);
  assert.equal(await (await fetch(url)).text(), 'home');
});

test('an open event stream goes on after a restart where it ended, and never gets an HTTP error', async (context) => {
  const stored = [1, 2, 3, 4];
  const backendWith = (known) => async (asked, answer) => {
    const last = Number(asked.headers['last-event-id'] ?? 0);
    const frames = stored.slice(last, known).map((id) => `id: ${id}\ndata: ${id}\n\n`);
    answer.writeHead(200, { 'Content-Type': 'text/event-stream' }).end(frames.join(''));
  };
  const old = await listening(context, backendWith(2));
  const { url } = await opened(context, old.port);
  const read = async (last) => {
    const headers = { Accept: 'text/event-stream', ...(last && { 'Last-Event-ID': String(last) }) };
    const answer = await fetch(`${url}/api/sessions/1/stream`, { headers });
    assert.equal(answer.status, 200);
    return [...(await answer.text()).matchAll(/^id: (\d+)$/gm)].map(([, id]) => Number(id));
  };
  const before = await read();
  await old.close();
  await assert.rejects(read(before.at(-1)), TypeError);
  await listening(context, backendWith(4), old.port);
  assert.deepEqual(
    [before, await read(before.at(-1))],
    [
      [1, 2],
      [3, 4],
    ],
  );
});

test('an upload that the page breaks off reaches the backend as broken off, and the site goes on', async (context) => {
  const broken = Promise.withResolvers();
  const arrived = Promise.withResolvers();
  const backend = await listening(context, (asked, answer) => {
    if (asked.method === 'GET') return void answer.end('ok');
    asked.once('data', arrived.resolve);
    asked.on('error', () => broken.resolve(asked.complete));
  });
  const { url, port } = await opened(context, backend.port);
  const headers = { host: `localhost:${port}`, 'Content-Length': 1_000_000 };
  const upload = request({ host: '127.0.0.1', port, method: 'POST', path: '/api/files', headers });
  upload.on('error', () => {});
  upload.write('part');
  await arrived.promise;
  upload.destroy();
  assert.equal(await broken.promise, false);
  assert.equal(await (await fetch(`${url}/api/health`)).text(), 'ok');
});

test('from a restart until the new pages are shown the API is closed, also when the backend already answers', async (context) => {
  const backend = await listening(context, (_, answer) => answer.end('ok'));
  const { site, url } = await opened(context, backend.port);
  site.closeApi();
  await assert.rejects(fetch(`${url}/api/health`), TypeError);
  assert.equal(await (await fetch(url)).text(), 'home');
  site.show(pagesOf({ '/index.html': 'new home' }));
  assert.equal(await (await fetch(`${url}/api/health`)).text(), 'ok');
});

test('a page of the build before still finds its files, and nothing else of that build', async (context) => {
  const { site, url } = await opened(context, 1, { '/index.html': 'one', '/old.html': 'one', '/assets/one.js': 'one' });
  site.show(pagesOf({ '/index.html': 'two', '/assets/two.js': 'two' }));
  const get = async (address) => {
    const answer = await fetch(`${url}${address}`);
    return answer.ok ? answer.text() : answer.status;
  };
  assert.deepEqual([await get('/'), await get('/assets/one.js'), await get('/old.html')], ['two', 'one', 404]);
  site.show(pagesOf({ '/index.html': 'three' }));
  assert.deepEqual([await get('/assets/two.js'), await get('/assets/one.js')], ['two', 404]);
});
