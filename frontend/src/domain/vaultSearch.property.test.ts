import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  foldersOf,
  linkWikiLinks,
  NOTE_LINK,
  parseQuery,
  resolveLink,
  searchNotes,
  tagQuery,
  vaultTree,
  type VaultEntry,
  type VaultFolder,
} from './vaultSearch';

const word = fc.constantFrom('alpha', 'Beta', 'gamma', 'run', 'Plan');
const note: fc.Arbitrary<VaultEntry> = fc.record({
  id: fc.uuid(),
  path: fc.array(word, { minLength: 1, maxLength: 4 }).map((parts) => `${parts.join('/')}.md`),
  title: fc.array(word, { minLength: 1, maxLength: 3 }).map((parts) => parts.join(' ')),
  properties: fc.record({ tags: fc.array(word, { maxLength: 3 }), aliases: fc.array(word, { maxLength: 2 }) }),
});
const notes = fc.array(note, { maxLength: 10 });
const token = fc.oneof(
  word,
  word.map((text) => `#${text}`),
  word.map((text) => `tag:${text}`),
);
const query = fc.array(token, { maxLength: 4 }).map((tokens) => tokens.join(' '));

const flatten = (folder: VaultFolder<VaultEntry>): VaultFolder<VaultEntry>[] => [folder, ...folder.folders.flatMap(flatten)];

describe('vault search', () => {
  it('files every note once in the folder of its path, with folders and notes sorted', () => {
    fc.assert(
      fc.property(notes, (input) => {
        const folders = flatten(vaultTree(input));
        const filed = folders.flatMap((folder) => folder.notes);
        expect(filed).toHaveLength(input.length);
        expect(new Set(filed)).toEqual(new Set(input));
        expect(
          folders
            .slice(1)
            .map((folder) => folder.path)
            .sort(),
        ).toEqual([...new Set(input.flatMap((item) => foldersOf(item.path)))].sort());
        for (const folder of folders) {
          for (const item of folder.notes) expect(foldersOf(item.path).at(-1) ?? '').toBe(folder.path);
          const names = folder.folders.map((child) => child.name);
          expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
          const titles = folder.notes.map((item) => item.title);
          expect(titles).toEqual([...titles].sort((a, b) => a.localeCompare(b)));
        }
      }),
    );
  });

  it('sorts each query token into lower case tags or words without losing one', () => {
    fc.assert(
      fc.property(fc.array(token, { maxLength: 6 }), (tokens) => {
        const { tags, words } = parseQuery(`  ${tokens.join('   ')} `);
        expect(tags.length + words.length).toBe(tokens.length);
        for (const text of [...tags, ...words]) expect(text).toMatch(/^[^\sA-Z#:]+$/);
      }),
    );
  });

  it('finds only given notes, in order, and never more when a query gets longer', () => {
    fc.assert(
      fc.property(notes, query, token, (input, text, extra) => {
        const found = searchNotes(input, text);
        expect(found).toEqual(input.filter((item) => found.includes(item)));
        expect(searchNotes(input, '')).toEqual(input);
        for (const item of searchNotes(input, `${text} ${extra}`)) expect(found).toContain(item);
      }),
    );
  });

  it('finds by a tag exactly the notes that carry it', () => {
    fc.assert(
      fc.property(notes, word, (input, tag) => {
        const carriers = input.filter((item) => (item.properties.tags as string[]).some((own) => own.toLowerCase() === tag.toLowerCase()));
        expect(searchNotes(input, tagQuery(tag))).toEqual(carriers);
      }),
    );
  });

  it('resolves a title, with any case or heading, to a given note with that name', () => {
    fc.assert(
      fc.property(fc.array(note, { minLength: 1, maxLength: 8 }), fc.nat(), word, (input, pick, heading) => {
        const wanted = input[pick % input.length] as VaultEntry;
        const found = resolveLink(`${wanted.title.toUpperCase()}#${heading}`, input);
        expect(input).toContain(found);
        expect(resolveLink(wanted.title, input)).toBe(found);
        expect(resolveLink('missing', input)).toBeUndefined();
      }),
    );
  });

  it('turns a wiki link into a note link that carries its target, and leaves embeds and plain text alone', () => {
    const target = fc.string({ minLength: 1 }).filter((text) => !/[[\]|]/.test(text) && text.trim() !== '');
    fc.assert(
      fc.property(target, (name) => {
        const linked = linkWikiLinks(`[[${name}]]`);
        const prefix = `[${name.trim()}](${NOTE_LINK}`;
        expect(linked.startsWith(prefix)).toBe(true);
        expect(decodeURIComponent(linked.slice(prefix.length, -1))).toBe(name.trim());
        expect(linkWikiLinks(`![[${name}]]`)).toBe(`![[${name}]]`);
      }),
    );
    fc.assert(
      fc.property(
        fc.string().filter((text) => !text.includes('[[')),
        (body) => {
          expect(linkWikiLinks(body)).toBe(body);
        },
      ),
    );
  });

  it('writes a link address that markdown reads whole, whatever brackets the target has', () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[a-z()' !*]{1,12}$/), (raw) => {
        fc.pre(raw.trim().length > 0);
        const address = linkWikiLinks(`[[${raw}]]`).split('](#note/')[1]?.slice(0, -1) ?? '';
        expect(address).not.toMatch(/[()\s]/);
        expect(decodeURIComponent(address)).toBe(raw.trim());
      }),
    );
  });
});
