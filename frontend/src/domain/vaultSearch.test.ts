import { describe, expect, it } from 'vitest';
import { foldersOf, linkWikiLinks, parseQuery, resolveLink, searchNotes, vaultTree, type VaultEntry } from './vaultSearch';

const note = (path: string, title: string, properties: VaultEntry['properties'] = {}): VaultEntry => ({
  id: path,
  path,
  title,
  properties,
});

const NOTES = [
  note('Notes/b.md', 'Beta', { tags: ['claude'] }),
  note('Dictionary/hill-climbing.md', 'Hill climbing', { aliases: ['hill-climb'], tags: ['ai-terms', 'Claude'] }),
  note('Projects/Nightdokk/flags.md', 'Flags'),
  note('Notes/a.md', 'Alpha'),
];

describe('vaultSearch', () => {
  it('builds the folder tree with folders first, each in alphabetical order', () => {
    const tree = vaultTree(NOTES);
    expect(tree.folders.map((folder) => folder.name)).toEqual(['Dictionary', 'Notes', 'Projects']);
    expect(tree.folders[1]?.notes.map((item) => item.title)).toEqual(['Alpha', 'Beta']);
    expect(tree.folders[2]?.folders[0]?.path).toBe('Projects/Nightdokk');
    expect(foldersOf('Projects/Nightdokk/flags.md')).toEqual(['Projects', 'Projects/Nightdokk']);
  });

  it('finds notes by words in the title, an alias or the path, and by tag:name or #name', () => {
    expect(parseQuery('tag:Claude hill #ai-terms')).toEqual({ tags: ['claude', 'ai-terms'], words: ['hill'] });
    expect(searchNotes(NOTES, 'tag:claude').map((item) => item.title)).toEqual(['Beta', 'Hill climbing']);
    expect(searchNotes(NOTES, 'climb').map((item) => item.title)).toEqual(['Hill climbing']);
    expect(searchNotes(NOTES, 'nightdokk').map((item) => item.title)).toEqual(['Flags']);
    expect(searchNotes(NOTES, 'tag:claude alpha')).toEqual([]);
  });

  it('finds the note of a [[link]] by title, file name or alias, and leaves embeds alone', () => {
    expect(resolveLink('hill climbing', NOTES)?.path).toBe('Dictionary/hill-climbing.md');
    expect(resolveLink('hill-climb#Why', NOTES)?.title).toBe('Hill climbing');
    expect(resolveLink('Missing', NOTES)).toBeUndefined();
    expect(linkWikiLinks('See [[Hill climbing|the term]] and ![[cover.png]].')).toBe(
      'See [the term](#note/Hill%20climbing) and ![[cover.png]].',
    );
  });
});
