import { homedir } from 'node:os';
import fc from 'fast-check';
import { expect, it, vi } from 'vitest';
import { InvalidValueError } from './errors.ts';
import {
  distinctFindings,
  findingsInText,
  ForbiddenPhrases,
  listPath,
  messageFrom,
  messagePath,
  parsePhrases,
  render,
} from './forbidden.ts';

const letters = fc.string({ unit: fc.constantFrom(...Array.from('abcdefghijklmnopqrstuvwxyzäöü0123456789')), minLength: 1, maxLength: 8 });
const wordLists = fc.array(letters, { minLength: 1, maxLength: 3 });
const separators = fc.constantFrom('', ' ', '-', '_', '  ', ' - ', '\t', '_-', '\x1c', '\x1f', '\x85', '\u00a0', '\u2028');
const boundaries = fc.constantFrom('', ' ', '-', '_', '.', '/', '(', '\n', '\u0301', '😀');

const spelled = (words: readonly string[]): fc.Arbitrary<string> =>
  fc
    .tuple(fc.array(fc.boolean(), { minLength: 24, maxLength: 24 }), fc.array(separators, { minLength: 2, maxLength: 2 }))
    .map(([capitals, between]) =>
      words
        .map((word, index) => {
          const cased = Array.from(word, (letter, place) => (capitals[index * 8 + place] ? letter.toUpperCase() : letter));
          return (index === 0 ? '' : (between[index - 1] ?? '')) + cased.join('');
        })
        .join(''),
    );
const spelledWords = wordLists.chain((words) => fc.record({ words: fc.constant(words), spelling: spelled(words) }));
const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);

it('any spelling between non letters is found', () => {
  fc.assert(
    fc.property(spelledWords, boundaries, boundaries, ({ words, spelling }, before, after) => {
      const phrase = words.join(' ');
      const [found, ...others] = new ForbiddenPhrases([phrase]).mentions(`${before}${spelling}${after}`);
      expect(found).toEqual({ phrase, line: before === '\n' ? 2 : 1 });
      expect(others).toEqual([]);
    }),
  );
});

it('a letter or digit next to the phrase is no match', () => {
  const glued = letters.chain((word) => fc.record({ word: fc.constant(word), spelling: spelled([word]) }));
  fc.assert(
    fc.property(glued, fc.oneof(letters, fc.constantFrom('𝒳', 'Ⅷ', '½', '漢')), ({ word, spelling }, glue) => {
      const forbidden = new ForbiddenPhrases([word]);
      expect(forbidden.mentions(`${glue}${spelling}`)).toEqual([]);
      expect(forbidden.mentions(`${spelling}${glue}`)).toEqual([]);
    }),
  );
});

it('a letter that is newer than the tables of Python is a letter too', () => {
  const forbidden = new ForbiddenPhrases(['Zed']);
  expect(forbidden.mentions('Zed\u1c89')).toEqual([]);
  expect(forbidden.mentions('\u1c89Zed')).toEqual([]);
  expect(forbidden.mentions('\u1c89 Zed')).toHaveLength(1);
  expect(new ForbiddenPhrases(['Zed\u1c89']).mentions('see zed x')).toEqual([]);
  expect(new ForbiddenPhrases(['Zed\u1c89']).mentions('see zed\u1c89 x')).toHaveLength(1);
});

it('other words are no match', () => {
  fc.assert(
    fc.property(wordLists, wordLists, (words, other) => {
      const isFound = new ForbiddenPhrases([words.join(' ')]).mentions(other.join(' ')).length > 0;
      if (isFound) expect(other.join('')).toContain(words.join(''));
    }),
  );
});

it('the line of a mention is counted from one', () => {
  fc.assert(
    fc.property(wordLists, fc.nat({ max: 5 }), (words, lines) => {
      const phrase = words.join(' ');
      const mentions = new ForbiddenPhrases([phrase]).mentions('\n'.repeat(lines) + phrase);
      expect(mentions).toEqual([{ phrase, line: lines + 1 }]);
    }),
  );
});

it('an entry without letters never matches', () => {
  fc.assert(
    fc.property(fc.array(fc.string({ unit: fc.constantFrom(...Array.from('-_ .,;:!?')), maxLength: 5 }), { maxLength: 4 }), (entries) => {
      expect(new ForbiddenPhrases(entries).rules).toEqual([]);
    }),
  );
});

it('comments and blank lines are not entries', () => {
  const blanks = fc.string({ unit: fc.constantFrom(' ', '\t', '\x1f'), maxLength: 3 });
  fc.assert(
    fc.property(fc.array(letters, { maxLength: 5 }), fc.array(blanks, { maxLength: 5 }), (entries, empty) => {
      const lines = [...entries, '# x', ...empty];
      expect(parsePhrases(lines.join('\n'))).toEqual(entries);
      expect(parsePhrases(lines.join('\x1e'))).toEqual(entries);
      expect(ForbiddenPhrases.from(bytesOf(lines.join('\r\n'))).rules.map(({ phrase }) => phrase)).toEqual(entries);
    }),
  );
});

it('every mention is found in the order of the list and of the text', () => {
  const text = 'Zed acme-rocket\nACME_ROCKET AcmeRocket zed\nZedge';
  expect(new ForbiddenPhrases(['Acme Rocket', 'Zed']).mentions(text)).toEqual([
    { phrase: 'Acme Rocket', line: 1 },
    { phrase: 'Acme Rocket', line: 2 },
    { phrase: 'Acme Rocket', line: 2 },
    { phrase: 'Zed', line: 1 },
    { phrase: 'Zed', line: 2 },
  ]);
});

it('a large text with a mention in every line does not take long', { timeout: 10_000 }, () => {
  const lines = 100_000;
  const mentions = new ForbiddenPhrases(['Acme Rocket']).mentions('some Acme Rocket text here to fill it up\n'.repeat(lines));
  expect(mentions).toHaveLength(lines);
  expect(mentions.at(-1)).toEqual({ phrase: 'Acme Rocket', line: lines });
});

it('letters that differ only in their case are the same as in Python', () => {
  const same = ['iIİı', 'sSſ', 'kK\u212a', 'åÅ\u212b', 'ßẞ', 'σςΣ', 'µμΜ', 'ǆǅǄ', '𐐀𐐨', '\u0390\u1fd3', '\u03b0\u1fe3', '\ufb05\ufb06'];
  for (const [first = '', ...others] of same.map((group) => Array.from(group))) {
    for (const other of others) {
      expect(new ForbiddenPhrases([first]).mentions(other), `${first} ${other}`).toHaveLength(1);
      expect(new ForbiddenPhrases([other]).mentions(first), `${other} ${first}`).toHaveLength(1);
    }
  }
  expect(new ForbiddenPhrases(['ß']).mentions('ss')).toEqual([]);
});

it('a missing list forbids nothing and a damaged one is an error', () => {
  expect(ForbiddenPhrases.from(null).rules).toEqual([]);
  expect(() => ForbiddenPhrases.from(new Uint8Array([0x5a, 0xff]))).toThrow(InvalidValueError);
  expect(() => messageFrom(new Uint8Array([0xff]))).toThrow('is not valid UTF-8');
});

it('the list and the message are in the config folder of the home', () => {
  const folder = `${homedir()}/.config/nightdokk`;
  expect(listPath({})).toBe(`${folder}/forbidden-phrases.txt`);
  expect(listPath({ NIGHTDOKK_FORBIDDEN_PHRASES: '' })).toBe(`${folder}/forbidden-phrases.txt`);
  expect(listPath({ NIGHTDOKK_FORBIDDEN_PHRASES: '/x/y.txt' })).toBe('/x/y.txt');
  expect(listPath({ NIGHTDOKK_FORBIDDEN_PHRASES: '/x//./y.txt/' })).toBe('/x/y.txt');
  expect(listPath({ NIGHTDOKK_FORBIDDEN_PHRASES: './lists/~y.txt' })).toBe('lists/~y.txt');
  expect(() => listPath({ NIGHTDOKK_FORBIDDEN_PHRASES: '~someone/y.txt' })).toThrow(InvalidValueError);
  expect(messagePath({})).toBe(`${folder}/forbidden-message.txt`);
  expect(messagePath({ NIGHTDOKK_FORBIDDEN_MESSAGE: '/x/m.txt' })).toBe('/x/m.txt');
});

it('without a message of your own the neutral one is shown', () => {
  const fallback = 'This phrase is on your local list of forbidden mentions. Rewrite the text without it.';
  expect(messageFrom(null)).toBe(fallback);
  expect(messageFrom(bytesOf(' \n\x1f'))).toBe(fallback);
  expect(messageFrom(bytesOf('\nRewrite it.\r\nPlease.\n'))).toBe('Rewrite it.\nPlease.');
});

it('a finding names its line only in a text of several lines', () => {
  const phrases = new ForbiddenPhrases(['Zed']);
  expect(findingsInText(phrases, 'PR title', '\nzed\n\n')).toEqual([{ phrase: 'Zed', where: 'PR title' }]);
  expect(findingsInText(phrases, 'the message', 'a\n\nzed')).toEqual([{ phrase: 'Zed', where: 'the message, line 3' }]);
});

it('a limit gives the first different findings, and does not read the text to its end', () => {
  const phrases = new ForbiddenPhrases(['Zed', 'Acme']);
  const text = 'zed zed acme\n'.repeat(30);
  const all = findingsInText(phrases, 'the message', text);
  expect(all).toHaveLength(60);
  for (const limit of [1, 20, 30, 31, 60, 61]) expect(findingsInText(phrases, 'the message', text, limit)).toEqual(all.slice(0, limit));
  const each = vi.spyOn(phrases, 'eachMention').mockImplementation(function* () {
    yield { phrase: 'Zed', line: 1 };
    yield { phrase: 'Zed', line: 1 };
    yield { phrase: 'Zed', line: 2 };
    throw new Error('read too far');
  });
  expect(findingsInText(phrases, 'the message', text, 2)).toHaveLength(2);
  expect(each).toHaveBeenCalledOnce();
});

it('a report names each finding once and ends with the message', () => {
  const found = [
    { phrase: 'Zed', where: 'a:1' },
    { phrase: 'Acme', where: 'a:1' },
    { phrase: 'Zed', where: 'a:1' },
  ];
  expect(distinctFindings(found)).toEqual(found.slice(0, 2));
  expect(render(found, 'Rewrite it.')).toBe('Forbidden mention of "Zed" in a:1\nForbidden mention of "Acme" in a:1\n\nRewrite it.');
});

it('two findings that read the same are both named', () => {
  const found = [
    { phrase: 'A', where: 'b" in c' },
    { phrase: 'A" in b', where: 'c' },
  ];
  const line = 'Forbidden mention of "A" in b" in c';
  expect(render(found, 'Rewrite it.')).toBe(`${line}\n${line}\n\nRewrite it.`);
});
