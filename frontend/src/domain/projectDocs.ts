import type { VaultEntry } from './vaultSearch';

export interface ProjectDocs {
  projectId: string;
  main: Readonly<Record<string, string>>;
}

export interface ProjectDoc extends VaultEntry {
  text: string;
}

export function docTitle(path: string, text: string): string {
  const heading = /^# +(.+)$/m.exec(text)?.[1]?.trim();
  return heading || (path.split('/').at(-1) ?? path);
}

export function docsOf({ main }: Pick<ProjectDocs, 'main'>): ProjectDoc[] {
  return Object.entries(main).map(([path, text]) => ({ id: path, path, title: docTitle(path, text), properties: {}, text }));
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
