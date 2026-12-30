/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

interface Rule {
  name: string;
  pattern: RegExp;
  caught: readonly string[];
}

const COMPONENT_RULES: readonly Rule[] = [
  {
    name: 'a style for the direct lines of an icon, which lie one level deeper',
    pattern: /\[&>(?:path|circle|ellipse|line|polygon|polyline|rect)\b/,
    caught: ["'[&>path:first-of-type]:fill-current'", "'[&>circle]:fill-current'"],
  },
  {
    name: 'a color of its own',
    pattern: /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b(?=["'`\]])|\b(?:rgba?|hsla?|hwb|oklch|oklab|lch|lab)\(/i,
    caught: ['className="bg-[#fff]"', "color: '#ff0000'", "color: 'rgb(1 2 3)'", 'fill="oklch(0.5 0.1 20)"'],
  },
  {
    name: 'a color class outside the theme',
    pattern:
      /(?<![\w-])(?:bg|text|border(?:-[trblxyse])?|ring|ring-offset|fill|stroke|outline|divide|decoration|accent|caret|from|via|to|shadow)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+)\b|(?<![\w-])(?:bg|fill|stroke|from|via|to)-\[/,
    caught: ['className="bg-white"', 'className="hover:text-black"', 'className="bg-red-500"', 'className="bg-[red]"'],
  },
  {
    name: 'a named color',
    pattern:
      /(?<![\w-])(?:color|background|backgroundColor|backgroundImage|fill|stroke|stopColor|floodColor|borderColor|outlineColor|textDecorationColor|accentColor|caretColor)(?:=|: ?)\{?["'](?!currentColor|none|transparent|inherit|bg-|bar-|chart-|var\(--|var\()[a-z]/,
    caught: ["style={{ color: 'red' }}", 'stroke="navy"', "background: 'white'"],
  },
  {
    name: 'a corner of its own',
    pattern:
      /(?<![\w-])rounded(?:-(?:[trblse]|[trbl][lr]|[se][se]))?(?![\w-]*(?<=-)(?:control|panel|overlay|badge|mark|dot|tab|switch|stage|stack|\(--token-))(?=[-\s"'`])|\bborder\w*Radius\b/,
    caught: ['className="rounded"', 'className="rounded-full"', 'className="rounded-t-lg"', 'className="rounded-[8px]"', 'borderRadius: 8'],
  },
  {
    name: 'a shadow of its own',
    pattern: /(?<![\w-])(?:drop-|inset-|text-)?shadow-(?!control\b|panel\b|overlay\b)[\w[(]|\b(?:boxShadow|textShadow)\b/,
    caught: ['className="shadow-lg"', 'className="shadow-[0_0_4px_red]"', "boxShadow: 'none'"],
  },
  {
    name: 'a line width of its own',
    pattern:
      /(?<![\w-])(?:border|divide)-(?:[trblxyse]-)?(?:\[|[1-9]\d*(?![\d/.]))|\bborder(?:Top|Right|Bottom|Left)?Width(?=[:=])|: ['"`]\d+px (?:solid|dashed)/,
    caught: ['className="border-2"', 'className="border-l-4"', 'className="border-t-[3px]"', "borderTop: '3px solid'"],
  },
  {
    name: 'type of its own',
    pattern:
      /(?<![\w-])(?:text-(?:xs|sm|base|lg|xl|[2-9]xl)\b|text-\[(?!clamp\([^\]]*cqw)|font-(?:\[(?!inherit\])|thin|extralight|light|extrabold|black|serif)|tracking-|(?<!first-letter:)uppercase\b|lowercase\b)|\b(?:fontFamily: (?!'inherit')|letterSpacing|textTransform|fontSize: ['"\d]|fontWeight: ['"\d])/,
    caught: [
      'className="text-[13px]"',
      'className="text-lg"',
      'className="font-[Georgia]"',
      'className="tracking-wide"',
      'className="uppercase"',
      "fontFamily: 'Georgia'",
    ],
  },
  {
    name: 'a padding of its own in pixels',
    pattern: /(?<![\w-])p[xytrblse]?-\[(?!calc\()|\bpadding(?:Top|Right|Bottom|Left|Inline|Block)?: ['"\d]/,
    caught: ['className="p-[13px]"', 'className="sm:px-[7px]"', "padding: '3px'"],
  },
  {
    name: 'a bar fill without its edge',
    pattern: /\b(?:bg|fill)-fill-|--color-fill-/,
    caught: ['className="bg-fill-work"'],
  },
];

const FRAME_RULES: readonly Rule[] = [
  {
    name: 'a card put together by hand instead of Panel',
    pattern: /(?<![\w-])border(?=[\s"'`])(?=.*(?<![\w-])rounded-panel\b)|(?<![\w-])rounded-panel\b(?=.*(?<![\w-])border[\s"'`])/,
    caught: ['className="border rounded-panel border-border"', 'className="rounded-panel bg-surface border"'],
  },
  {
    name: 'a frame without corners from the theme',
    pattern: /["'`](?:[^"'`]*\s)?border(?=[\s"'`])(?![^"'`]*(?<![\w-])rounded-)(?<!rounded-[^"'`]*)/,
    caught: ['className="border border-border p-2"', "'flex border'"],
  },
  {
    name: 'the line, corner and shadow of a card used apart',
    pattern: /(?<![\w-])shadow-panel\b|(?<![\w-])panel-(?:card|selected|question|message)\b/,
    caught: ['className="shadow-panel"', 'className="panel-card"'],
  },
];

const DRAWING_RULES: readonly Rule[] = [
  {
    name: 'type set on a chart text',
    pattern: /\b(?:fontSize|fontWeight|fontFamily|letterSpacing)=/,
    caught: ['<text fontSize="12">', '<text fontWeight={700}>'],
  },
];

const STYLE_RULES: readonly Rule[] = [
  {
    name: 'a color of its own',
    pattern:
      /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|oklch|oklab|lch|lab)\(|(?:color|background|fill|stroke|border[a-z-]*|outline|box-shadow|text-shadow): [^;]*\b(?:white|black|red|green|blue|orange|gray|grey|yellow|navy|teal|purple|pink)\b(?![-)])/i,
    caught: ['color: #ff0000;', 'color: oklch(0.5 0.1 20);', 'background: white;', 'border: 0 solid red;'],
  },
  {
    name: 'a shadow of its own',
    pattern: /(?:box-shadow|text-shadow): (?!none|var\(--token-)(?!\s*(?:inset )?0 0 0 var\()[^;]*\d(?:px|rem)|drop-shadow\(/,
    caught: ['box-shadow: 0 2px 4px var(--color-text);', 'filter: drop-shadow(0 1px 2px);'],
  },
  {
    name: 'a line or corner of its own',
    pattern: /border(?:-[a-z]+)*-radius: [1-9.]|(?:border|outline)[a-z-]*: [^;]*\b[\d.]+(?:px|rem)\b|inset 0 0 0 [\d.]/,
    caught: ['border-radius: 8px;', 'border-top: 1px dashed var(--color-border);', 'outline: 2px solid;'],
  },
  {
    name: 'type of its own',
    pattern:
      /font-family: (?!var\(|inherit)|letter-spacing: (?!var\(|inherit|normal)|text-transform: (?!var\(|inherit|none)|\bfont: \d|font-(?:size|weight): [1-9.]/,
    caught: ['font-family: Georgia;', 'letter-spacing: 0.1em;', 'text-transform: uppercase;', 'font: 500 1rem;', 'font-size: 13px;'],
  },
];

const COMPONENTS = import.meta.glob<string>(['../**/*.{ts,tsx}', '!**/*.test.*', '!../styles/**', '!../test/**', '!../mocks/**'], {
  query: '?raw',
  import: 'default',
  eager: true,
});
const STYLES = import.meta.glob<string>('./*.css', { query: '?raw', import: 'default', eager: true });
const REPORT_DRAWINGS = ['ChatArtifacts.tsx', 'MockShot.tsx'];
const DRAWN = Object.fromEntries(Object.entries(COMPONENTS).filter(([file]) => !REPORT_DRAWINGS.some((name) => file.endsWith(`/${name}`))));

const SCREENS = Object.fromEntries(
  Object.entries(COMPONENTS).filter(([file]) => !file.startsWith('../ui/') && !file.endsWith('/Gallery.tsx')),
);

function broken(files: Readonly<Record<string, string>>, { pattern }: Rule): string[] {
  return Object.entries(files).flatMap(([file, content]) =>
    content.split('\n').flatMap((line, index) => (pattern.test(line) ? [`${file}:${String(index + 1)} ${line.trim().slice(0, 120)}`] : [])),
  );
}

describe('what a component may set itself', () => {
  it('reads the files it checks', () => {
    expect(Object.keys(COMPONENTS).length).toBeGreaterThan(200);
    expect(Object.values(STYLES).filter((css) => css.length === 0)).toEqual([]);
  });

  it.each(COMPONENT_RULES)('no component has $name', (rule) => {
    expect(broken(COMPONENTS, rule)).toEqual([]);
  });

  it.each(FRAME_RULES)('no screen has $name', (rule) => {
    expect(broken(SCREENS, rule)).toEqual([]);
  });

  it.each(DRAWING_RULES)('no chart has $name', (rule) => {
    expect(broken(DRAWN, rule)).toEqual([]);
  });

  it.each(STYLE_RULES)('no shared style has $name', (rule) => {
    expect(broken(STYLES, rule)).toEqual([]);
  });

  it.each(
    [...COMPONENT_RULES, ...FRAME_RULES, ...DRAWING_RULES, ...STYLE_RULES].flatMap((rule) => rule.caught.map((code) => ({ code, rule }))),
  )('catches $code', ({ code, rule }) => {
    expect(rule.pattern.test(code)).toBe(true);
  });
});
