import type { VaultEntry } from './vaultSearch';

export interface DocBranch {
  name: string;
  runId: string;
  changes: Readonly<Record<string, string | null>>;
}

export interface ProjectDocs {
  projectId: string;
  main: Readonly<Record<string, string>>;
  branches: readonly DocBranch[];
}

export type DocState = 'same' | 'changed' | 'new' | 'deleted';

export interface ProjectDoc extends VaultEntry {
  before: string;
  text: string;
  state: DocState;
}

export function docTitle(path: string, text: string): string {
  const heading = /^# +(.+)$/m.exec(text)?.[1]?.trim();
  return heading || (path.split('/').at(-1) ?? path);
}

function stateOf(before: string | undefined, text: string | null): DocState {
  if (text === null) return 'deleted';
  if (before === undefined) return 'new';
  return before === text ? 'same' : 'changed';
}

export function docsOn({ main, branches }: Pick<ProjectDocs, 'main' | 'branches'>, branchName: string | null): ProjectDoc[] {
  const branch = branches.find(({ name }) => name === branchName);
  const before = new Map(Object.entries(main));
  const after = new Map<string, string | null>([...before, ...Object.entries(branch?.changes ?? {})]);
  return [...after].flatMap(([path, text]) => {
    const old = before.get(path);
    if (old === undefined && text === null) return [];
    const shown = text ?? old ?? '';
    return [
      { id: path, path, title: docTitle(path, shown), properties: {}, before: old ?? '', text: text ?? '', state: stateOf(old, text) },
    ];
  });
}

export function openedDoc(docs: readonly ProjectDoc[], path: string | null): ProjectDoc | null {
  if (path !== null) return docs.find((doc) => doc.path === path) ?? null;
  return docs.find((doc) => doc.path === 'README.md') ?? docs[0] ?? null;
}

export function linkedDoc(docs: readonly ProjectDoc[], from: string, href: string): ProjectDoc | null {
  if (/^[a-z][a-z\d+.-]*:|^[#/]/i.test(href)) return null;
  const parts = from.split('/').slice(0, -1);
  for (const part of (href.split('#')[0] ?? '').split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '.' && part !== '') parts.push(part);
  }
  return docs.find((doc) => doc.path === parts.join('/')) ?? null;
}
