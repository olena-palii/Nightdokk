/// <reference types="vite/client" />
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PALETTE_TOKEN_GROUPS } from './theme';

const HERE = dirname(fileURLToPath(import.meta.url));
const TOKENS_CSS = readFileSync(join(HERE, 'tokens.css'), 'utf8');
const THEMES = Object.entries(import.meta.glob<string>('./themes/*.css', { query: '?raw', import: 'default', eager: true })).map(
  ([path, css]) => ({
    name: path.replace(/^.*\/|\.css$/g, ''),
    css,
  }),
);
const STYLES = import.meta.glob<string>('./*.css', { query: '?raw', import: 'default', eager: true });

interface Rgb {
  r: number;
  g: number;
  b: number;
}

type TokenMap = Record<string, string>;

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function parseDeclarations(body: string): TokenMap {
  const result: TokenMap = {};
  for (const rawLine of body.split(';')) {
    const line = rawLine.trim();
    if (!line.startsWith('--')) continue;
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const name = line.slice(0, colon).trim();
    const value = line.slice(colon + 1).trim();
    result[name] = value;
  }
  return result;
}

function colorTokens(decls: TokenMap): Record<string, string> {
  return Object.fromEntries(Object.entries(decls).filter(([k]) => k.startsWith('--color-')));
}

interface CssBlock {
  selector: string;
  body: string;
}

function cssBlocks(css: string): CssBlock[] {
  return [...stripCssComments(css).matchAll(/([^{}]+)\{([^{}]+)\}/g)].map((match) => ({
    selector: match[1]?.trim() ?? '',
    body: match[2] ?? '',
  }));
}

function themeSelectors(name: string) {
  const root = `:root[data-design='${name}']`;
  return { shared: root, light: `${root}[data-theme='light']`, dark: `${root}[data-theme='dark']` };
}

function themeModes({ name, css }: { name: string; css: string }): [string, TokenMap][] {
  const selectors = themeSelectors(name);
  const declared = new Map(cssBlocks(css).map(({ selector, body }) => [selector, parseDeclarations(body)]));
  return (['light', 'dark'] as const).map((mode) => [
    `${name} ${mode}`,
    { ...declared.get(selectors.shared), ...declared.get(selectors[mode]) },
  ]);
}

const OKLCH = /^oklch\(([\d.]+)(%?) ([\d.]+) ([\d.]+)\)$/;

function toEncodedChannel(linear: number): number {
  const channel = Math.min(1, Math.max(0, linear));
  return 255 * (channel <= 0.0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - 0.055);
}

function parseOklch(value: string): Rgb | undefined {
  const match = OKLCH.exec(value);
  if (!match) return undefined;
  const lightness = Number(match[1]) / (match[2] ? 100 : 1);
  const hue = (Number(match[4]) * Math.PI) / 180;
  const [a, b] = [Number(match[3]) * Math.cos(hue), Number(match[3]) * Math.sin(hue)];
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return {
    r: toEncodedChannel(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: toEncodedChannel(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: toEncodedChannel(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  };
}

function resolveVar(value: string, tokens: TokenMap, depth: number): Rgb | undefined {
  const varMatch = /^var\((--[a-z0-9-]+)\)$/.exec(value);
  if (!varMatch) return undefined;
  const refName = varMatch[1];
  if (!refName || !(refName in tokens)) {
    throw new Error(`Unresolved token reference: ${value}`);
  }
  return resolveColor(tokens[refName] ?? '', tokens, depth + 1);
}

const toLinearChannel = (channel: number) => {
  const s = channel / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

function toOklab({ r, g, b }: Rgb): [number, number, number] {
  const [lr, lg, lb] = [r, g, b].map(toLinearChannel) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function chroma(color: Rgb): number {
  const [, a, b] = toOklab(color);
  return Math.hypot(a, b);
}

function resolveColor(raw: string, tokens: TokenMap, depth = 0): Rgb {
  if (depth > 6) throw new Error(`Circular token reference: ${raw}`);
  const value = raw.trim();

  const resolved = parseOklch(value) ?? resolveVar(value, tokens, depth);
  if (resolved) return resolved;

  throw new Error(`Unsupported color syntax in contrast checker: "${raw}"`);
}

function relativeLuminance({ r, g, b }: Rgb): number {
  const toLinear = (channel: number) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(a: Rgb, b: Rgb): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

const COMPONENT_SOURCES = import.meta.glob<string>(
  ['../ui/**/*.tsx', '../features/**/*.tsx', '../prototype/**/*.tsx', '../gallery/**/*.tsx', '!**/*.test.tsx'],
  { query: '?raw', import: 'default', eager: true },
);

const SOURCES = import.meta.glob<string>(['../**/*.{ts,tsx}', '!**/*.test.*'], { query: '?raw', import: 'default', eager: true });
const themeColors = Object.fromEntries(
  cssBlocks(TOKENS_CSS)
    .filter(({ selector }) => selector === '@theme')
    .flatMap(({ body }) => Object.entries(colorTokens(parseDeclarations(body)))),
);
const blocks = new Map(THEMES.flatMap(themeModes));

function tokensIn(text: string): string[] {
  return [...text.matchAll(/--token-[a-z0-9-]*[a-z0-9]/g)].map(([name]) => name);
}

type ContrastPair = readonly [fgToken: string, bgToken: string, minRatio: number];

const SURFACES = ['--token-surface', '--token-surface-muted', '--token-surface-subtle', '--token-surface-elevated'];
const TEXTS = ['heading', 'text', 'text-secondary', 'accent-text'];
const QUIET_TEXTS = ['text-muted', 'text-faint'];
const STATUSES = ['attention', 'review', 'danger', 'success', 'info'];
const STATES = ['--token-hover', '--token-highlight'];
const SOFTS = [...STATUSES, 'limit'].map((status) => `--token-${status}-soft`);
const AAA = 7;
const MARK = 3;
const SERIES = [1, 2, 3, 4, 5, 6, 7, 8].map((place) => `--token-viz-${String(place)}`);
const FILLS = ['work', 'success', 'attention', 'danger', 'review', 'info', 'neutral'];

const CONTRAST_PAIRS: readonly ContrastPair[] = [
  ...[...SURFACES, ...STATES].flatMap((bg) => TEXTS.map((fg): ContrastPair => [`--token-${fg}`, bg, AAA])),
  ...[...SURFACES, '--token-hover'].flatMap((bg) => QUIET_TEXTS.map((fg): ContrastPair => [`--token-${fg}`, bg, AAA])),
  ...SOFTS.map((bg): ContrastPair => ['--token-heading', bg, AAA]),
  ...FILLS.map((fill): ContrastPair => ['--token-on-fill', `--token-fill-${fill}`, AAA]),
  ...[...SURFACES, ...STATES].flatMap((bg) => ['--token-work', '--token-border-strong'].map((edge): ContrastPair => [edge, bg, MARK])),
  ...SERIES.map((series): ContrastPair => [series, '--token-surface', MARK]),
  ['--token-on-primary', '--token-primary-hover', AAA],
  ['--token-on-primary', '--token-primary-press', AAA],
  ['--token-on-primary', '--token-primary', AAA],
  ['--token-on-highlight', '--token-highlight', AAA],
  ['--token-on-accent', '--token-accent', AAA],
  ...STATUSES.flatMap((status): ContrastPair[] => [
    [`--token-${status}-text`, `--token-${status}-soft`, AAA],
    ...[...SURFACES, ...STATES].flatMap((bg): ContrastPair[] => [
      [`--token-${status}-text`, bg, AAA],
      [`--token-${status}`, bg, MARK],
    ]),
  ]),
];

function contrastFailures(key: string, decls: TokenMap): string[] {
  return CONTRAST_PAIRS.flatMap(([fgToken, bgToken, minRatio]) => {
    const ratio = contrastRatio(resolveColor(decls[fgToken] ?? '', decls), resolveColor(decls[bgToken] ?? '', decls));
    return ratio < minRatio ? [`${key}: ${fgToken} on ${bgToken} = ${ratio.toFixed(2)}:1 (min ${minRatio.toFixed(1)}:1)`] : [];
  });
}

function elevationIssues(key: string, decls: TokenMap): string[] {
  const issues: string[] = [];
  const surface = resolveColor(decls['--token-surface'] ?? '', decls);
  const muted = resolveColor(decls['--token-surface-muted'] ?? '', decls);
  const subtle = resolveColor(decls['--token-surface-subtle'] ?? '', decls);
  const elevated = resolveColor(decls['--token-surface-elevated'] ?? '', decls);

  const surfaceVsMuted = contrastRatio(surface, muted);
  const surfaceVsSubtle = contrastRatio(surface, subtle);
  const surfaceVsElevated = contrastRatio(surface, elevated);

  if (surfaceVsMuted < 1.04 || surfaceVsMuted > 1.35) {
    issues.push(`${key}: surface vs surface-muted = ${surfaceVsMuted.toFixed(2)}:1 (expected 1.04..1.35)`);
  }
  if (surfaceVsSubtle < 1.08 || surfaceVsSubtle > 1.65) {
    issues.push(`${key}: surface vs surface-subtle = ${surfaceVsSubtle.toFixed(2)}:1 (expected 1.08..1.65)`);
  }
  if (surfaceVsElevated > 1.55) {
    issues.push(`${key}: surface vs surface-elevated = ${surfaceVsElevated.toFixed(2)}:1 (expected <= 1.55)`);
  }
  return issues;
}

describe('Theme palette system (tokens.css & theme.ts)', () => {
  it('declares each theme as shared values plus a light and a dark palette', () => {
    expect(THEMES.length).toBeGreaterThan(0);
    for (const { name, css } of THEMES) {
      const { shared, light, dark } = themeSelectors(name);
      const declared = cssBlocks(css);
      expect(declared.map(({ selector }) => selector)).toEqual([shared, light, dark]);
      const names = declared.map(({ body }) => [...body.matchAll(/^\s*(--[\w-]+):/gm)].map((match) => match[1]));
      for (const list of names) expect(list.filter((token, index) => list.indexOf(token) !== index)).toEqual([]);
      expect(names[1], `${name}: light and dark differ`).toEqual(names[2]);
    }
  });

  it('gives every value the app reads in every theme, and none that nothing reads', () => {
    const read = new Set([...Object.values(SOURCES), ...Object.values(STYLES)].flatMap(tokensIn));
    for (const [key, decls] of blocks) {
      const own = new Set(Object.values(decls).flatMap(tokensIn));
      expect(
        [...read, ...own].filter((token) => !(token in decls)),
        `${key} misses`,
      ).toEqual([]);
      expect(
        Object.keys(decls).filter((token) => !read.has(token) && !own.has(token)),
        `${key} has unused`,
      ).toEqual([]);
    }
  });

  it('keeps theme names out of components and shared styles', () => {
    expect(Object.values(STYLES).every((css) => css.length > 0)).toBe(true);
    const text = { ...SOURCES, ...STYLES };
    const named = Object.entries(text).filter(([, content]) => /data-design=|\[data-design/.test(content));
    expect(named.map(([file]) => file)).toEqual([]);
  });

  it('takes corners, shadows, line widths and type from the theme', () => {
    const inComponents =
      /\b(?:rounded|shadow)-\[|\bborder-(?:[trblxy]-)?(?:[2-9]\b|\[)|\bboxShadow\b|\bborderRadius\b|\bshadow-(?:sm|md|lg|xl)\b/;
    const inStyles = /border-radius: [1-9.]|\d(?:px|rem) (?:solid|dashed)|\bfont: \d|font-(?:size|weight): [1-9.]|inset 0 0 0 \d/;
    const fixed = [
      ...Object.entries(COMPONENT_SOURCES).filter(([, content]) => inComponents.test(content)),
      ...Object.entries(STYLES).filter(([, content]) => inStyles.test(content)),
    ];
    expect(fixed.map(([file]) => file)).toEqual([]);
  });

  it('exposes every --color-* token in the Component Gallery PALETTE_TOKEN_GROUPS', () => {
    const galleryVars = new Set(PALETTE_TOKEN_GROUPS.flatMap((group) => group.tokens.map((t) => t.cssVar)));
    const cssVars = Object.keys(themeColors);

    const missingFromGallery = cssVars.filter((v) => !galleryVars.has(v));
    const extraInGallery = [...galleryVars].filter((v) => !(v in themeColors));

    expect(missingFromGallery, 'Tokens in tokens.css missing from Gallery').toEqual([]);
    expect(extraInGallery, 'Tokens in Gallery missing from tokens.css').toEqual([]);
  });

  it('meets WCAG AAA contrast for text, 3:1 for marks, bar edges, chart series and toggles in every theme', () => {
    const failures: string[] = [];

    for (const [key, decls] of blocks) {
      failures.push(...contrastFailures(key, decls));
    }

    expect(failures, failures.join('\n')).toEqual([]);
  });

  it('keeps every status colorful against the surface in every theme', () => {
    const issues: string[] = [];
    for (const [key, decls] of blocks) {
      const surface = resolveColor(decls['--token-surface'] ?? '', decls);
      for (const status of STATUSES) {
        const mark = resolveColor(decls[`--token-${status}`] ?? '', decls);
        const extra = chroma(mark) - chroma(surface);
        if (extra < 0.04) issues.push(`${key}: --token-${status} is only ${extra.toFixed(3)} more chromatic than the surface`);
      }
    }
    expect(issues, issues.join('\n')).toEqual([]);
  });

  it('keeps surface elevation steps cohesive (visible separation without harsh contrast)', () => {
    const issues: string[] = [];

    for (const [key, decls] of blocks) {
      issues.push(...elevationIssues(key, decls));
    }

    expect(issues, issues.join('\n')).toEqual([]);
  });

  it('draws every bar with a shared bar style, so none misses its contrast edge', () => {
    const bare = Object.entries(COMPONENT_SOURCES).filter(([, content]) => /\b(?:bg|fill)-fill-|--color-fill-/.test(content));
    expect(bare.map(([file]) => file)).toEqual([]);
  });

  it('uses theme tokens, never the colors of the Tailwind palette', () => {
    const palette =
      /[\w-]+-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:50|[1-9]00|950)\b/g;
    const found = Object.entries(COMPONENT_SOURCES).flatMap(([file, content]) =>
      (content.match(palette) ?? []).map((name) => `${file}: ${name}`),
    );
    expect(found).toEqual([]);
  });

  it('forbids invalid token utility classes and raw hex colors in UI/feature components', () => {
    const violations: string[] = [];
    const entries = Object.entries(COMPONENT_SOURCES);
    expect(entries.length).toBeGreaterThan(20);

    for (const [file, content] of entries) {
      if (/\btext-text-primary\b/.test(content)) {
        violations.push(`${file}: invalid class "text-text-primary" (use "text-text")`);
      }
      const hexMatches = content.match(/#[0-9a-fA-F]{6}\b/g);
      if (hexMatches && hexMatches.length > 0) {
        violations.push(`${file}: raw hex color(s) found (${hexMatches.join(', ')})`);
      }
    }

    expect(violations, violations.join('\n')).toEqual([]);
  });
});
