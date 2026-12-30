/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import { PALETTE_SECTIONS, SHARED_SECTIONS, type ThemeSection, type ThemeValue } from './themeContract';

const THEMES = Object.entries(import.meta.glob<string>('./themes/*.css', { query: '?raw', import: 'default', eager: true })).map(
  ([path, css]) => ({ name: path.replace(/^.*\/|\.css$/g, ''), css }),
);
const [firstTheme] = THEMES;

const TYPES = new Map<string, ThemeValue>([...SHARED_SECTIONS, ...PALETTE_SECTIONS].flatMap(({ tokens }) => Object.entries(tokens)));

const LENGTH = String.raw`-?[\d.]+(?:px|rem|em)`;
const COLOR = String.raw`(?:transparent|currentColor|#0000|oklch\([\d.]+ [\d.]+ [\d.]+(?: \/ [\d.]+%)?\)|color-mix\(in oklab, var\(--token-[\w-]+\) [\d.]+%, (?:transparent|var\(--token-[\w-]+\))\)|var\(--token-[\w-]+\))`;
const LAYER = String.raw`(?:inset )?(?:(?:0|${LENGTH}) ){2,4}${COLOR}`;
const LAYERS = String.raw`${LAYER}(?:, ${LAYER})*`;
const SHAPES: Record<ThemeValue, string> = {
  color: COLOR,
  length: String.raw`${LENGTH}|clamp\([\w., ]+\)`,
  percent: String.raw`[\d.]+%`,
  number: String.raw`[\d.]+`,
  weight: '[1-9][0-9]{2}|inherit',
  font: String.raw`(?:'[^']+'|-?[\w-]+)(?:, (?:'[^']+'|-?[\w-]+))*`,
  tracking: 'normal|-?[0-9.]+em',
  case: 'none|uppercase|lowercase|capitalize',
  cap: 'butt|round|square',
  join: 'miter|round|bevel',
  shadow: LAYERS,
  line: 'solid|dashed|dotted|double',
  edge: `none|${LAYERS}`,
  shown: 'none|inline',
  motion: String.raw`none|[a-z-]+ [\d.]+s [a-z-]+ infinite(?: alternate)?`,
};

function fits(type: ThemeValue, value: string): boolean {
  const named = [...value.matchAll(/var\(--token-([\w-]+)\)/g)].map((match) => TYPES.get(match[1] ?? ''));
  if (/^var\([^()]*\)$/.test(value)) return named[0] === type;
  // eslint-disable-next-line security/detect-non-literal-regexp
  return named.every((found) => found === 'color') && new RegExp(`^(?:${SHAPES[type]})$`).test(value);
}

function sectionsOf(body: string) {
  return body
    .split(/\n\s*\n/)
    .map((group) => [...group.matchAll(/^\s*--token-([\w-]+):\s*([^;]+);/gm)].map(([, name = '', value = '']) => ({ name, value })))
    .filter((group) => group.length > 0);
}

function sectionProblems(body: string, contract: readonly ThemeSection[]): string[] {
  const found = sectionsOf(body);
  const misplaced = contract.flatMap(({ section, tokens }, index) => {
    const names = (found[index] ?? []).map(({ name }) => name).join(' ');
    return names === Object.keys(tokens).join(' ') ? [] : [`section "${section}" has other values or another order: ${names}`];
  });
  const extra = found.length > contract.length ? ['more sections than the contract'] : [];
  const wrong = found.flat().filter(({ name, value }) => {
    const type = TYPES.get(name);
    return type !== undefined && !fits(type, value);
  });
  return [...misplaced, ...extra, ...wrong.map(({ name, value }) => `${name}: "${value}" is not a ${TYPES.get(name) ?? ''}`)];
}

function themeProblems(name: string, css: string): string[] {
  const root = `:root[data-design='${name}']`;
  const blocks = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector = '', body = '']) => ({ selector: selector.trim(), body }));
  const selectors = blocks.map(({ selector }) => selector).join(' | ');
  if (selectors !== `${root} | ${root}[data-theme='light'] | ${root}[data-theme='dark']`) return [`wrong blocks: ${selectors}`];
  const [shared, light, dark] = blocks.map(({ body }) => body);
  const others = blocks.flatMap(({ body }) => [...body.matchAll(/^\s*(?!--token-)([\w-]+):\s*([^;]+);/gm)].map((match) => match[0].trim()));
  return [
    ...sectionProblems(shared ?? '', SHARED_SECTIONS),
    ...sectionProblems(light ?? '', PALETTE_SECTIONS),
    ...sectionProblems(dark ?? '', PALETTE_SECTIONS),
    ...(others.join(' ') === 'color-scheme: light; color-scheme: dark;' ? [] : [`other declarations: ${others.join(' ')}`]),
  ];
}

describe('the theme contract', () => {
  it.each(THEMES)('$name has every section in order, with a fitting value for each name', ({ name, css }) => {
    expect(themeProblems(name, css)).toEqual([]);
  });

  it.each([
    ['a missing value', /\n {2}--token-radius-panel:[^;]+;/, ''],
    ['an unknown value', '  --token-radius-panel:', '  --token-made-up: 1px;\n  --token-radius-panel:'],
    ['a value in the wrong section', '\n\n  --token-shadow-control:', '\n  --token-shadow-control:'],
    ['a word for a length', /--token-radius-panel: [^;]+/, '--token-radius-panel: banana'],
    ['a length without a unit', '--token-focus-width: 2px', '--token-focus-width: 2'],
    ['a color for a length', /--token-radius-panel: [^;]+/, '--token-radius-panel: var(--token-surface)'],
    ['no shadow where a layer is needed', /--token-shadow-panel: [^;]+/, '--token-shadow-panel: none'],
    ['a color for the kind of a line', '--token-question-line: solid', '--token-question-line: red'],
    ['a color outside OKLCH', /--token-surface: [^;]+/, '--token-surface: #ffffff'],
    ['a layout declaration', '  color-scheme: light;', '  color-scheme: light;\n  display: none;'],
    ['a rule for a component', /$/, '\n.night-mast { display: none; }\n'],
  ])('refuses %s', (_, from, to) => {
    const css = firstTheme?.css ?? '';
    const broken = css.replace(from, to);
    expect(broken).not.toBe(css);
    expect(themeProblems(firstTheme?.name ?? '', broken)).not.toEqual([]);
  });
});
