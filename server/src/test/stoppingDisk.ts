import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { onTestFinished, vi } from 'vitest';

export type Trouble = 'the server stops' | 'the disk fails once';
export type Lost = 'nothing' | 'new names' | 'names' | 'contents' | 'names and contents';
export const LOSSES: readonly Lost[] = ['nothing', 'new names', 'names', 'contents', 'names and contents'];

export class StoppedError extends Error {}

async function contentOf(written: unknown): Promise<Buffer> {
  if (written instanceof Uint8Array) return Buffer.from(written);
  const chunks: Uint8Array[] = [];
  for await (const chunk of written as AsyncIterable<Uint8Array>) chunks.push(chunk);
  return Buffer.concat(chunks);
}

interface Entry {
  readonly isFolder: boolean;
  flushed: Buffer;
}

export class StoppingDisk {
  readonly steps: string[] = [];
  readonly #root: string;
  #entries = new Map<string, Entry>();
  #flushedNames = new Map<string, Entry>();
  #countdown = Infinity;
  #awaited: string | null = null;
  #trouble: Trouble = 'the server stops';
  #isStopped = false;

  constructor(root: string) {
    this.#root = root;
    vi.restoreAllMocks();
    this.#watchNames();
    this.#watchFiles();
    onTestFinished(() => void vi.restoreAllMocks());
  }

  breakAt(step: number, trouble: Trouble): void {
    this.#countdown = step;
    this.#trouble = trouble;
  }

  get isStopped(): boolean {
    return this.#isStopped;
  }

  breakAtNext(name: string, trouble: Trouble): void {
    this.breakAt(Infinity, trouble);
    this.#awaited = name;
  }

  step(name: string): void {
    if (this.breaks(name)) throw this.#error();
  }

  breaks(name: string): boolean {
    if (this.#isStopped) throw new StoppedError();
    this.steps.push(name);
    if (name === this.#awaited) {
      this.#awaited = null;
      this.#countdown = 0;
    }
    this.#countdown -= 1;
    if (this.#countdown !== -1) return false;
    this.#isStopped = this.#trouble === 'the server stops';
    return true;
  }

  startAgain(lost: Lost = 'nothing'): void {
    this.#isStopped = false;
    if (lost === 'nothing') return;
    const names = this.#namesAfter(lost);
    const kept = [...names].filter(([file]) => this.#isReachable(file, names)).sort(([a], [b]) => a.length - b.length);
    const contents = new Map(
      [...this.#entries].filter(([file, entry]) => !entry.isFolder && existsSync(file)).map(([file, entry]) => [entry, readFileSync(file)]),
    );
    for (const name of readdirSync(this.#root)) rmSync(path.join(this.#root, name), { recursive: true });
    for (const [file, entry] of kept) {
      if (entry.isFolder) mkdirSync(file);
      else writeFileSync(file, lost === 'names' || lost === 'new names' ? (contents.get(entry) ?? entry.flushed) : entry.flushed);
      if (!entry.isFolder) entry.flushed = readFileSync(file);
    }
    this.#entries = new Map(kept);
    this.#flushedNames = new Map(kept);
  }

  #namesAfter(lost: Lost): Map<string, Entry> {
    if (lost === 'contents') return this.#entries;
    if (lost !== 'new names') return this.#flushedNames;
    return new Map([...this.#flushedNames].filter(([file]) => this.#entries.has(file)));
  }

  #isReachable(file: string, names: Map<string, Entry>): boolean {
    const parent = path.dirname(file);
    return parent === this.#root || (names.has(parent) && this.#isReachable(parent, names));
  }

  #error(): Error {
    if (this.#trouble === 'the server stops') return new StoppedError();
    return Object.assign(new Error('EIO: i/o error, write'), { errno: -5, code: 'EIO', syscall: 'write' });
  }

  #flush(file: string): void {
    if (!lstatSync(file).isDirectory()) {
      const entry = this.#entries.get(file);
      if (entry !== undefined) entry.flushed = readFileSync(file);
      return;
    }
    const isIn = ([name]: [string, Entry]) => path.dirname(name) === file;
    this.#flushedNames = new Map([...[...this.#flushedNames].filter((each) => !isIn(each)), ...[...this.#entries].filter(isIn)]);
  }

  #watchNames(): void {
    const { mkdir, rename, link, unlink } = fs;
    vi.spyOn(fs, 'mkdir').mockImplementation(async (folder, options) => {
      const name = String(folder);
      if (!existsSync(name)) this.step('mkdir');
      const first = await mkdir(name, options);
      for (let each = name; each !== this.#root && !this.#entries.has(each); each = path.dirname(each)) {
        this.#entries.set(each, { isFolder: true, flushed: Buffer.alloc(0) });
      }
      return first;
    });
    vi.spyOn(fs, 'rename').mockImplementation(async (from, to) => {
      this.step(`rename to ${path.basename(String(to))}`);
      await rename(from, to);
      this.#name(String(to), String(from));
      this.#entries.delete(String(from));
    });
    vi.spyOn(fs, 'link').mockImplementation(async (from, to) => {
      this.step(`link to ${path.basename(String(to))}`);
      await link(from, to);
      this.#name(String(to), String(from));
    });
    vi.spyOn(fs, 'unlink').mockImplementation(async (file) => {
      if (this.#isStopped) throw new StoppedError();
      if (existsSync(String(file))) this.step(`unlink ${path.basename(String(file))}`);
      await unlink(file);
      this.#entries.delete(String(file));
    });
  }

  #name(to: string, from: string): void {
    const entry = this.#entries.get(from);
    if (entry === undefined) throw new Error(`${from} is not known`);
    this.#entries.set(to, entry);
  }

  #watchFiles(): void {
    const { open } = fs;
    vi.spyOn(fs, 'open').mockImplementation(async (name, flags, mode) => {
      if (this.#isStopped) throw new StoppedError();
      const file = String(name);
      const base = path.basename(file);
      const isNew = !existsSync(file);
      const handle = await open(file, flags, mode);
      if (isNew) this.#entries.set(file, { isFolder: false, flushed: Buffer.alloc(0) });
      const real = { write: handle.writeFile.bind(handle), cut: handle.truncate.bind(handle) };
      handle.writeFile = async (content) => {
        const whole = await contentOf(content);
        this.step(`before the write to ${base}`);
        const breaks = this.breaks(`half of the write to ${base}`);
        await real.write(breaks ? whole.subarray(0, Math.floor(whole.length / 2)) : whole);
        if (breaks) throw this.#error();
      };
      handle.sync = () => {
        return Promise.resolve().then(() => {
          this.step(`flush ${base}`);
          this.#flush(file);
        });
      };
      handle.truncate = async (size) => {
        this.step(`cut ${base}`);
        await real.cut(size);
      };
      return handle;
    });
  }
}
