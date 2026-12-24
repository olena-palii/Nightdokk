import { noteTags, type NoteProperties } from './vault';

export interface VaultEntry {
  id: string;
  path: string;
  title: string;
  properties: NoteProperties;
}

export interface VaultFolder<Note extends VaultEntry> {
  name: string;
  path: string;
  folders: VaultFolder<Note>[];
  notes: Note[];
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
const byTitle = (a: VaultEntry, b: VaultEntry) => a.title.localeCompare(b.title);

export function vaultTree<Note extends VaultEntry>(notes: readonly Note[]): VaultFolder<Note> {
  const root: VaultFolder<Note> = { name: '', path: '', folders: [], notes: [] };
  for (const note of notes) {
    let folder = root;
    for (const name of note.path.split('/').slice(0, -1)) {
      const path = folder.path ? `${folder.path}/${name}` : name;
      let child = folder.folders.find((item) => item.name === name);
      if (!child) {
        child = { name, path, folders: [], notes: [] };
        folder.folders.push(child);
      }
      folder = child;
    }
    folder.notes.push(note);
  }
  const sort = (folder: VaultFolder<Note>) => {
    folder.folders.sort(byName).forEach(sort);
    folder.notes.sort(byTitle);
  };
  sort(root);
  return root;
}

export function foldersOf(path: string): string[] {
  const names = path.split('/').slice(0, -1);
  return names.map((_, index) => names.slice(0, index + 1).join('/'));
}

export interface VaultQuery {
  tags: string[];
  words: string[];
}

export function parseQuery(query: string): VaultQuery {
  const tags: string[] = [];
  const words: string[] = [];
  for (const token of query.trim().toLowerCase().split(/\s+/).filter(Boolean)) {
    const tag = /^(?:tag:|#)(.+)$/.exec(token)?.[1];
    if (tag) tags.push(tag);
    else words.push(token);
  }
  return { tags, words };
}

const aliasesOf = (properties: NoteProperties): string[] => {
  const aliases = properties.aliases ?? null;
  return Array.isArray(aliases) ? (aliases as readonly string[]).map(String) : typeof aliases === 'string' ? [aliases] : [];
};

export function searchNotes<Note extends VaultEntry>(notes: readonly Note[], query: string): Note[] {
  const { tags, words } = parseQuery(query);
  return notes.filter((note) => {
    const own = noteTags(note.properties).map((tag) => tag.toLowerCase());
    const text = [note.title, note.path, ...aliasesOf(note.properties)].join('\n').toLowerCase();
    return tags.every((tag) => own.includes(tag)) && words.every((word) => text.includes(word));
  });
}

export const tagQuery = (tag: string) => `tag:${tag}`;

const fileName = (path: string) => (path.split('/').pop() ?? path).replace(/\.md$/i, '');

export function resolveLink<Note extends VaultEntry>(target: string, notes: readonly Note[]): Note | undefined {
  const name = target.split('#')[0]?.trim().toLowerCase() ?? '';
  return notes.find(
    (note) =>
      note.title.toLowerCase() === name ||
      fileName(note.path).toLowerCase() === name ||
      note.path.replace(/\.md$/i, '').toLowerCase() === name ||
      aliasesOf(note.properties).some((alias) => alias.toLowerCase() === name),
  );
}

export const NOTE_LINK = '#note/';

const linkAddress = (target: string) =>
  encodeURIComponent(target).replace(/[()!'*]/g, (sign) => `%${sign.charCodeAt(0).toString(16).toUpperCase()}`);

export function linkWikiLinks(body: string): string {
  return body.replace(
    /(?<!!)\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g,
    (_, target: string, text?: string) => `[${(text ?? target).trim()}](${NOTE_LINK}${linkAddress(target.trim())})`,
  );
}
