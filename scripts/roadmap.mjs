import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FEATURE_HEADER = '| Feature | What you get | Milestone | Needs | Touches |';
const CODE_HEADER = '| Touches | Code |';
const NONE = '–';
export const MILESTONES = ['mvp', 'next', 'later'];

const cells = (row) =>
  row
    .split('|')
    .slice(1, -1)
    .map((cell) => cell.trim());
const name = (cell, row) => {
  const match = /^`([a-z0-9-]+)`$/.exec(cell);
  if (!match) throw new Error(`Expected one name in backticks, got "${cell}" in: ${row}`);
  return match[1];
};
const names = (cell, row) => (cell === NONE ? [] : cell.split(', ').map((part) => name(part, row)));

function rowsBelow(lines, headerIndex) {
  const start = headerIndex + 2;
  const length = lines.slice(start).findIndex((line) => !line.startsWith('|'));
  return lines.slice(start, length === -1 ? undefined : start + length);
}

export function parseRoadmap(markdown) {
  const lines = markdown.split('\n');
  const codeIndex = lines.indexOf(CODE_HEADER);
  if (codeIndex === -1) throw new Error(`Missing table: ${CODE_HEADER}`);
  const code = new Set(rowsBelow(lines, codeIndex).map((row) => name(cells(row)[0], row)));

  const features = new Map();
  let section = null;
  lines.forEach((line, index) => {
    if (line.startsWith('### ')) section = line.slice(4);
    if (line !== FEATURE_HEADER) return;
    for (const row of rowsBelow(lines, index)) {
      const columns = cells(row);
      if (columns.length !== 5) throw new Error(`Expected 5 columns in: ${row}`);
      const id = name(columns[0], row);
      if (features.has(id)) throw new Error(`Duplicate feature: ${id}`);
      const milestone = columns[2];
      if (!MILESTONES.includes(milestone)) {
        throw new Error(`${id} has unknown milestone "${milestone}"; use ${MILESTONES.join(', ')}`);
      }
      features.set(id, { id, section, milestone, needs: names(columns[3], row), touches: names(columns[4], row) });
    }
  });
  if (features.size === 0) throw new Error(`Missing table: ${FEATURE_HEADER}`);

  for (const { id, milestone, needs, touches } of features.values()) {
    for (const need of needs) {
      const needed = features.get(need);
      if (!needed) throw new Error(`${id} needs unknown feature: ${need}`);
      if (MILESTONES.indexOf(needed.milestone) > MILESTONES.indexOf(milestone)) {
        throw new Error(`${id} (${milestone}) needs ${need}, which comes later (${needed.milestone})`);
      }
    }
    for (const area of touches) if (!code.has(area)) throw new Error(`${id} touches unknown code: ${area}`);
  }
  return features;
}

function waitingCounts(features) {
  const waiting = new Map([...features.keys()].map((id) => [id, new Set()]));
  const visit = (id, from) => {
    for (const need of features.get(id).needs) {
      if (waiting.get(need).has(from)) continue;
      waiting.get(need).add(from);
      visit(need, from);
    }
  };
  for (const id of features.keys()) visit(id, id);
  return new Map([...waiting].map(([id, set]) => [id, set.size]));
}

export function planWaves(features, { only = [...features.keys()], done: built = [] } = {}) {
  const counts = waitingCounts(features);
  const todo = only.map((id) => features.get(id));
  const waves = [];
  const done = new Set(built);
  while (todo.some(({ id }) => !done.has(id))) {
    const wave = todo.filter(({ id, needs }) => !done.has(id) && needs.every((need) => done.has(need)));
    if (wave.length === 0) {
      const stuck = todo.filter(({ id }) => !done.has(id)).map(({ id }) => id);
      throw new Error(`Circular dependency among or before: ${stuck.join(', ')}`);
    }
    wave.sort((a, b) => counts.get(b.id) - counts.get(a.id));
    for (const { id } of wave) done.add(id);
    waves.push(wave);
  }
  return waves;
}

export function planMilestones(features) {
  const built = [];
  return MILESTONES.map((milestone) => {
    const only = [...features.values()].filter((feature) => feature.milestone === milestone).map(({ id }) => id);
    const waves = planWaves(features, { only, done: built });
    built.push(...only);
    return { milestone, waves };
  });
}

const list = (ids) => ids.map((id) => `\`${id}\``).join(', ');

function wavesTable(features) {
  const rows = planMilestones(features).flatMap(({ milestone, waves }) =>
    waves.map((wave, index) => {
      const byArea = Map.groupBy(
        wave.flatMap(({ id, touches }) => touches.map((area) => ({ id, area }))),
        ({ area }) => area,
      );
      const shared = [...byArea]
        .filter(([, users]) => users.length > 1)
        .map(([area, users]) => `**${area}:** ${list(users.map(({ id }) => id))}`);
      return `| ${milestone} | ${index + 1} | ${list(wave.map(({ id }) => id))} | ${shared.join('<br>') || NONE} |`;
    }),
  );
  return ['| Milestone | Wave | Can start | Same code, so one after another |', '|---|---|---|---|', ...rows].join('\n');
}

const MILESTONE_STYLES = ['  classDef mvp stroke-width:3px', '  classDef later color:#888'];
const styled = (ids, features) =>
  ['mvp', 'later'].flatMap((milestone) => {
    const marked = ids.filter((id) => features.get(id).milestone === milestone);
    return marked.length > 0 ? [`  class ${marked.join(',')} ${milestone}`] : [];
  });

function sectionDiagram(features, section) {
  const own = [...features.values()].filter((feature) => feature.section === section);
  if (own.length === 0) throw new Error(`No features in section: ${section}`);
  const ownIds = new Set(own.map(({ id }) => id));
  const outside = [...new Set(own.flatMap(({ needs }) => needs))].filter((id) => !ownIds.has(id));
  return [
    '```mermaid',
    'flowchart LR',
    ...outside.map((id) => `  ${id}(["${id}"]):::outside`),
    ...own.map(({ id }) => `  ${id}["${id}"]`),
    ...own.flatMap(({ id, needs }) => needs.map((need) => `  ${need} --> ${id}`)),
    ...styled([...ownIds], features),
    '  classDef outside stroke-dasharray: 4 4',
    ...MILESTONE_STYLES,
    '```',
  ].join('\n');
}

function mvpDiagram(features) {
  const mvp = [...features.values()].filter(({ milestone }) => milestone === MILESTONES[0]);
  const sections = Map.groupBy(mvp, ({ section }) => section);
  return [
    '```mermaid',
    'flowchart LR',
    ...[...sections].flatMap(([section, own], index) => [
      `  subgraph s${index}["${section}"]`,
      ...own.map(({ id }) => `    ${id}["${id}"]`),
      '  end',
    ]),
    ...mvp.flatMap(({ id, needs }) => needs.map((need) => `  ${need} --> ${id}`)),
    '```',
  ].join('\n');
}

export function renderRoadmap(markdown) {
  const features = parseRoadmap(markdown);
  const sections = new Set([...features.values()].map(({ section }) => section));
  const drawn = new Set();
  const once = { waves: 0, mvp: 0 };
  let section = null;
  const rendered = markdown.replace(
    /^### (.+)$|<!-- generated:(waves|mvp|diagram) -->\n[\s\S]*?<!-- \/generated -->/gm,
    (match, heading, kind) => {
      if (heading) {
        section = heading;
        return match;
      }
      if (kind === 'diagram') drawn.add(section);
      else once[kind] += 1;
      const body = kind === 'waves' ? wavesTable(features) : kind === 'mvp' ? mvpDiagram(features) : sectionDiagram(features, section);
      return `<!-- generated:${kind} -->\n${body}\n<!-- /generated -->`;
    },
  );
  for (const [kind, count] of Object.entries(once)) {
    if (count !== 1) throw new Error(`Expected exactly one generated:${kind} block`);
  }
  for (const id of sections) if (!drawn.has(id)) throw new Error(`Missing generated:diagram block in section: ${id}`);
  return rendered;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = fileURLToPath(new URL('../docs/roadmap.md', import.meta.url));
  const current = readFileSync(file, 'utf8');
  const rendered = renderRoadmap(current);
  if (!process.argv.includes('--check')) writeFileSync(file, rendered);
  else if (rendered !== current) {
    console.error('docs/roadmap.md is out of date. Run `npm run roadmap`.');
    process.exit(1);
  }
}
