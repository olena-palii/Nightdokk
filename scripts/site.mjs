import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer, request as ask } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream';

const THIS_COMPUTER = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
const ASSETS = '/assets/';
const LOOPBACK = ['127.0.0.1', '::1'];
const NO_IPV6 = new Set(['EADDRNOTAVAIL', 'EAFNOSUPPORT']);
const TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

export function readPages(folder) {
  const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  return new Map(
    files.map((entry) => {
      const file = path.join(entry.parentPath, entry.name);
      const url = `/${path.relative(folder, file).split(path.sep).join('/')}`;
      return [url, { body: readFileSync(file), type: TYPES[path.extname(file)] ?? 'application/octet-stream' }];
    }),
  );
}

export async function buildPages(folder, output) {
  const frontend = path.join(folder, 'frontend');
  const vite = path.join(frontend, 'node_modules/vite/bin/vite.js');
  if (!existsSync(vite)) {
    console.error(`The site cannot be built because the frontend of ${folder} is not installed. Run npm run setup`);
    return null;
  }
  const built = mkdtempSync(path.join(tmpdir(), 'nightdokk-pages-'));
  try {
    const build = [vite, 'build', '--outDir', built, '--emptyOutDir', '--logLevel', 'error'];
    const done = await output(process.execPath, build, { cwd: frontend });
    return done === null ? null : readPages(built);
  } finally {
    rmSync(built, { recursive: true, force: true });
  }
}

function listen(server, port, address) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, address, () => {
      server.off('error', reject);
      resolve(server.address().port);
    });
  });
}

export class Site {
  #backendPort;
  #pages = new Map();
  #earlierPages = new Map();
  #open = false;
  #servers = [];

  constructor(backendPort) {
    this.#backendPort = backendPort;
  }

  show(pages) {
    this.showPages(pages);
    this.#open = true;
  }

  showPages(pages) {
    this.#earlierPages = this.#pages;
    this.#pages = pages;
  }

  closeApi() {
    this.#open = false;
  }

  async open(preferred) {
    for (let port = preferred; ; port++) {
      try {
        return await this.#listenOnBoth(port);
      } catch (error) {
        this.close();
        if (error.code !== 'EADDRINUSE') throw error;
      }
    }
  }

  close() {
    for (const server of this.#servers.splice(0)) {
      server.close();
      server.closeAllConnections();
    }
  }

  async #listenOnBoth(preferred) {
    let port = preferred;
    for (const address of LOOPBACK) {
      const server = createServer((request, response) => this.#answer(request, response));
      try {
        port = await listen(server, port, address);
        this.#servers.push(server);
      } catch (error) {
        if (address !== '::1' || !NO_IPV6.has(error.code)) throw error;
      }
    }
    return port;
  }

  #answer(request, response) {
    if (!THIS_COMPUTER.test(request.headers.host ?? '')) {
      response.writeHead(403).end('Open Nightdokk at localhost\n');
      return;
    }
    const [address] = request.url.split('?');
    if (address.startsWith('/api/')) {
      if (this.#open) this.#forward(request, response);
      else response.destroy();
    } else this.#sendPage(address === '/' ? '/index.html' : address, request.method, response);
  }

  #sendPage(address, method, response) {
    const named = address.startsWith(ASSETS);
    const page = this.#pages.get(address) ?? (named ? this.#earlierPages.get(address) : undefined);
    if (!page || !['GET', 'HEAD'].includes(method)) {
      response.writeHead(page ? 405 : 404).end();
      return;
    }
    response.writeHead(200, {
      'Content-Type': page.type,
      'Content-Length': page.body.length,
      'Cache-Control': named ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    response.end(method === 'HEAD' ? undefined : page.body);
  }

  #forward(request, response) {
    const headers = { ...request.headers };
    delete headers.connection;
    const earlier = headers['x-forwarded-for'];
    const client = request.socket.remoteAddress;
    headers['x-forwarded-for'] = earlier ? `${earlier},${client}` : client;
    const { method, url } = request;
    const forwarded = ask({ host: '127.0.0.1', port: this.#backendPort, agent: false, method, path: url, headers });
    forwarded.on('response', (answer) => {
      delete answer.headers.connection;
      response.writeHead(answer.statusCode, answer.headers);
      response.flushHeaders();
      pipeline(answer, response, () => {});
    });
    forwarded.on('error', () => {
      if (!response.headersSent) response.destroy();
    });
    response.on('close', () => forwarded.destroy());
    request.pipe(forwarded);
  }
}
