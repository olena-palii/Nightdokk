import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseRoadmap, planMilestones, planWaves, renderRoadmap } from './roadmap.mjs';

const roadmap = (...rows) => `| Touches | Code |
|---|---|
| \`git\` | vcs |

<!-- generated:waves -->
<!-- /generated -->

<!-- generated:mvp -->
<!-- /generated -->

### Runs

| Feature | What you get | Milestone | Needs | Touches |
|---|---|---|---|---|
${rows.join('\n')}

<!-- generated:diagram -->
<!-- /generated -->
`;
const ids = (waves) => waves.map((wave) => wave.map(({ id }) => id));
const waveIds = (markdown) => ids(planWaves(parseRoadmap(markdown)));

test('a feature starts in the wave after the last thing it needs', () => {
  const markdown = roadmap('| `c` | C | mvp | `a`, `b` | – |', '| `a` | A | mvp | – | – |', '| `b` | B | mvp | `a` | – |');
  assert.deepEqual(waveIds(markdown), [['a'], ['b'], ['c']]);
});

test('inside a wave, the feature that most others wait for comes first', () => {
  const markdown = roadmap(
    '| `a` | A | mvp | – | – |',
    '| `b` | B | mvp | – | – |',
    '| `c` | C | mvp | `b` | – |',
    '| `d` | D | mvp | `c` | – |',
  );
  assert.deepEqual(waveIds(markdown)[0], ['b', 'a']);
});

test('each milestone has its own waves and counts the earlier ones as built', () => {
  const markdown = roadmap('| `a` | A | mvp | – | – |', '| `b` | B | next | `a` | – |', '| `c` | C | next | – | – |');
  const planned = planMilestones(parseRoadmap(markdown)).map(({ milestone, waves }) => [milestone, ids(waves)]);
  assert.deepEqual(planned, [
    ['mvp', [['a']]],
    ['next', [['b', 'c']]],
    ['later', []],
  ]);
});

test('features of one wave that touch the same code are listed', () => {
  const rendered = renderRoadmap(roadmap('| `a` | A | mvp | – | `git` |', '| `b` | B | mvp | – | `git` |'));
  assert.match(rendered, /\| mvp \| 1 \| `a`, `b` \| \*\*git:\*\* `a`, `b` \|/);
});

test('the MVP diagram has only MVP features, grouped by section', () => {
  const rendered = renderRoadmap(roadmap('| `a` | A | mvp | – | – |', '| `b` | B | mvp | `a` | – |', '| `c` | C | next | `b` | – |'));
  const mvp = rendered.split('<!-- generated:mvp -->')[1].split('<!-- /generated -->')[0];
  assert.match(mvp, /subgraph s0\["Runs"\]/);
  assert.match(mvp, /a --> b/);
  assert.doesNotMatch(mvp, /\bc\b/);
});

test('rendering twice changes nothing', () => {
  const rendered = renderRoadmap(roadmap('| `a` | A | mvp | – | – |', '| `b` | B | later | `a` | – |'));
  assert.match(rendered, /a --> b/);
  assert.match(rendered, /class a mvp/);
  assert.match(rendered, /class b later/);
  assert.equal(renderRoadmap(rendered), rendered);
});

test('mistakes in the table are rejected', () => {
  assert.throws(() => waveIds(roadmap('| `a` | A | mvp | `b` | – |', '| `b` | B | mvp | `a` | – |')), /Circular dependency/);
  assert.throws(() => parseRoadmap(roadmap('| `a` | A | mvp | `gone` | – |')), /a needs unknown feature: gone/);
  assert.throws(() => parseRoadmap(roadmap('| `a` | A | mvp | – | `gone` |')), /a touches unknown code: gone/);
  assert.throws(() => parseRoadmap(roadmap('| `a` | A | mvp | – | – |', '| `a` | A | mvp | – | – |')), /Duplicate feature: a/);
  assert.throws(() => parseRoadmap(roadmap('| `a` | A | – | – |')), /Expected 5 columns/);
  assert.throws(() => parseRoadmap(roadmap('| `a` | A | soon | – | – |')), /a has unknown milestone "soon"/);
  assert.throws(
    () => parseRoadmap(roadmap('| `a` | A | mvp | `b` | – |', '| `b` | B | next | – | – |')),
    /a \(mvp\) needs b, which comes later \(next\)/,
  );
});
