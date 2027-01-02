import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ALLOW_LIST, findProblems, findViolations } from './check.mjs';

const CHECK = fileURLToPath(new URL('./check.mjs', import.meta.url));
const PYTHON = 'backend/tests/test_planted.py';
const UI = 'frontend/src/planted.test.tsx';

function plant(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'test-hygiene-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}

const lines = (...text) => `${text.join('\n')}\n`;
const rules = (t, files) => findViolations(plant(t, files)).map(({ file, rule, place }) => `${file} ${rule} ${place}`);
const count = (t, file, text) => findViolations(plant(t, { [file]: text })).length;

test('the check fails on a planted sleep, retry, and skip', (t) => {
  const planted = {
    sleep: lines('import time', 'def test_x():', '    time.sleep(1)'),
    retry: lines('import pytest', '@pytest.mark.flaky', 'def test_x():', '    pass'),
    skip: lines('import pytest', '@pytest.mark.skip', 'def test_x():', '    pass'),
  };
  const said = { sleep: 'sleeps', retry: 'retries', skip: 'skipped' };
  for (const [rule, text] of Object.entries(planted)) {
    const run = spawnSync(process.execPath, [CHECK, plant(t, { [PYTHON]: text })], { encoding: 'utf-8' });
    assert.equal(run.status, 1, rule);
    assert.match(run.stderr, new RegExp(`${PYTHON}:\\d+: test_x .*${said[rule]}`), rule);
  }
  assert.equal(spawnSync(process.execPath, [CHECK, plant(t, { [PYTHON]: 'def test_x():\n    pass\n' })]).status, 0);
});

test('Python sleeps are found through aliases and references', (t) => {
  const found = rules(t, {
    [PYTHON]: lines(
      'import asyncio',
      'import time as clock',
      'from time import sleep',
      'from asyncio import sleep as nap',
      'def test_a():',
      '    clock.sleep(0.1)',
      '    sleep(1)',
      'async def test_b():',
      '    await asyncio.sleep(1)',
      '    await nap(delay=0.5)',
      '    await asyncio.to_thread(clock.sleep, 1)',
      '    await asyncio.sleep(0)',
      '    await nap(0)',
    ),
  });
  assert.equal(found.length, 5);
  assert.ok(found.every((violation) => violation.includes(' sleep ')));
});

test('Python retries are marks, plugins, settings, and loops that swallow a failed assert', (t) => {
  const loop = (guard) => lines('import contextlib', 'def test_x():', '    for _ in range(3):', ...guard);
  const swallowing = [
    '        try:',
    '            assert ready()',
    '            break',
    '        except AssertionError:',
    '            pass',
  ];
  assert.equal(count(t, PYTHON, loop(swallowing)), 1);
  assert.equal(count(t, PYTHON, loop(['        with contextlib.suppress(Exception):', '            assert ready()'])), 1);
  assert.equal(count(t, PYTHON, loop(['        assert ready()'])), 0);
  assert.equal(count(t, PYTHON, 'from flaky import flaky\n'), 1);
  assert.equal(count(t, PYTHON, lines('from pytest import mark', 'pytestmark = mark.flaky(reruns=2)')), 1);
  assert.equal(count(t, 'backend/pyproject.toml', lines('[dependency-groups]', 'dev = ["pytest-rerunfailures>=1"]')), 1);
  assert.equal(count(t, 'backend/pyproject.toml', lines('[tool.pytest.ini_options]', 'addopts = "--reruns 2"')), 1);
});

test('a Python skip needs a reason', (t) => {
  const skip = (mark) => count(t, PYTHON, lines('import pytest', mark, 'def test_x():', '    pass'));
  assert.equal(skip('@pytest.mark.skip'), 1);
  assert.equal(skip('@pytest.mark.skip()'), 1);
  assert.equal(skip("@pytest.mark.skip(reason='')"), 1);
  assert.equal(skip('@pytest.mark.skipif(True)'), 1);
  assert.equal(count(t, PYTHON, lines('import pytest', 'def test_x():', '    pytest.skip()')), 1);
  assert.equal(skip("@pytest.mark.skip(reason='needs Podman')"), 0);
  assert.equal(skip("@pytest.mark.skipif(True, reason='needs Podman')"), 0);
  assert.equal(count(t, PYTHON, lines('import pytest', 'def test_x():', "    pytest.skip('needs Podman')")), 0);
});

test('frontend and script tests may not wait for real', (t) => {
  assert.equal(count(t, UI, 'await new Promise((done) => setTimeout(done, 50));\n'), 1);
  assert.equal(count(t, UI, 'await sleep(50);\nwindow.setTimeout(done, delay);\n'), 2);
  assert.equal(count(t, UI, "import { setTimeout as pause } from 'node:timers/promises';\nawait pause(50);\n"), 1);
  assert.equal(count(t, 'frontend/e2e/planted.spec.ts', 'await page.waitForTimeout(500);\n'), 1);
  assert.equal(count(t, 'frontend/src/test/helpers.ts', 'setTimeout(done, 5);\n'), 1);
  assert.equal(count(t, 'scripts/planted.test.mjs', 'setTimeout(done, 5);\n'), 1);
  assert.equal(count(t, UI, 'setTimeout(done);\nsetTimeout(done, 0);\nvi.advanceTimersByTime(500);\n'), 0);
  assert.equal(count(t, 'frontend/src/app.ts', 'setTimeout(done, 50);\n'), 0);
});

test('frontend retries are options, settings, flags, and loops that catch a failed expect', (t) => {
  assert.equal(count(t, UI, "it('x', { retry: 2 }, () => {});\n"), 1);
  assert.equal(count(t, UI, 'test.describe.configure({ retries: 2 });\n'), 1);
  assert.equal(count(t, UI, 'for (;;) { try { expect(ready()).toBe(true); break; } catch {} }\n'), 1);
  assert.equal(count(t, 'frontend/vite.config.ts', 'export default { test: { retry: 3 } };\n'), 1);
  assert.equal(count(t, 'frontend/playwright.layout.config.ts', 'export default { retries: env.CI ? 2 : 0 };\n'), 1);
  assert.equal(count(t, 'frontend/package.json', '{ "scripts": { "test": "vitest run --retry=2" } }\n'), 1);
  assert.equal(count(t, UI, "const step = { retries: 3 };\nit('x', () => expect({ retry: 1 }).toBeDefined());\n"), 0);
  assert.equal(count(t, 'frontend/vite.config.ts', 'export default { test: { retry: 0 } };\n'), 0);
});

test('a frontend skip or todo needs a reason', (t) => {
  const rejected = [
    "it.skip('x', () => {});",
    "describe.skip('x', () => {});",
    "test.describe.skip('x', () => {});",
    "it.concurrent.skip.each([1])('x', () => {});",
    "xit('x', () => {});",
    "xdescribe('x', () => {});",
    "it.todo('x');",
    "test.fixme('x', () => {});",
    "it.skipIf(isCi)('x', () => {});",
    "import { it as spec } from 'vitest';\nspec.skip('x', () => {});",
    "it('x', (context) => context.skip());",
    "it('x', ({ skip }) => skip());",
    "test('x', { skip: true }, () => {});",
    "const skip = true;\ntest('x', { skip }, () => {});",
    "const todo = true;\ntest('x', { todo }, () => {});",
    "test('x', { skip: isCi ? 'needs Podman' : true }, () => {});",
    "test('x', { skip: true || 'needs Podman' }, () => {});",
    "it.fails('x', () => {});",
    'test.fail();',
  ];
  for (const text of rejected) assert.equal(count(t, UI, `${text}\n`), 1, text);
  const accepted = [
    "test.skip(isMobile, 'the panel is desktop only');",
    "it('x', (context) => context.skip('needs a browser'));",
    "test('x', { skip: isCi && 'needs Podman' }, () => {});",
    "items.skip('x');",
    "test.fail(isMobile, 'the panel is desktop only');",
    "test('x', { skip: isCi ? 'needs Podman' : false }, () => {});",
  ];
  for (const text of accepted) assert.equal(count(t, UI, `${text}\n`), 0, text);
});

test('Python expected failures and other ways to skip need a reason, and a strict xfail', (t) => {
  const marked = (mark) => count(t, PYTHON, lines('import pytest', mark, 'def test_x():', '    pass'));
  const inside = (statement) => count(t, PYTHON, lines('import pytest', 'import unittest', 'def test_x():', `    ${statement}`));
  assert.equal(marked("@pytest.mark.skip('needs Podman')"), 0);
  assert.equal(marked("@pytest.mark.skip(reason='  ')"), 1);
  assert.equal(marked("@pytest.mark.skipif('needs Podman')"), 1);
  assert.equal(marked('@pytest.mark.xfail'), 1);
  assert.equal(marked("@pytest.mark.xfail(reason='known')"), 1);
  assert.equal(marked('@pytest.mark.xfail(strict=True)'), 1);
  assert.equal(marked("@pytest.mark.xfail(reason='known', strict=True)"), 0);
  assert.equal(inside("pytest.xfail('known')"), 1);
  assert.equal(inside("pytest.importorskip('podman')"), 1);
  assert.equal(inside("pytest.importorskip('podman', reason='optional')"), 0);
  assert.equal(inside('raise unittest.SkipTest'), 1);
  assert.equal(inside("raise unittest.SkipTest(' ')"), 1);
  assert.equal(inside("raise unittest.SkipTest('needs Podman')"), 0);
  assert.equal(inside('with pytest.raises(unittest.SkipTest): pass'), 0);
});

test('Python names follow their scope, False is not zero, and package names are normalised', (t) => {
  const scoped = lines('def test_a():', '    from time import sleep', 'def test_b(sleep):', '    sleep(1)');
  assert.equal(count(t, PYTHON, scoped), 0);
  assert.equal(count(t, PYTHON, lines('def test_a():', '    from time import sleep', '    sleep(1)')), 1);
  assert.equal(count(t, PYTHON, lines('import asyncio', 'async def test_a():', '    await asyncio.sleep(False)')), 1);
  const dependency = (name) => count(t, 'backend/pyproject.toml', lines('[dependency-groups]', `dev = ["${name}"]`));
  assert.equal(dependency('Pytest_RerunFailures>=1'), 1);
  assert.equal(dependency('flaky-reporter'), 0);
});

test('retry flags are found in CI, hook, and pytest settings, but not on a download', (t) => {
  const step = (command) => lines('jobs:', '  a:', '    steps:', '      - name: Test', `        run: ${command}`);
  const workflow = '.github/workflows/ci.yml';
  assert.equal(count(t, workflow, step('npm run test:layout -- --retries=2')), 1);
  assert.equal(count(t, workflow, step('curl --retry 3 https://example.test && uv run pytest')), 0);
  assert.equal(count(t, workflow, step('curl https://example.test && uv run pytest --reruns 2')), 1);
  assert.equal(count(t, 'lefthook.yml', lines('pre-commit:', '  jobs:', '    - run: npx vitest --retry 2')), 1);
  assert.equal(count(t, 'pytest.ini', lines('[pytest]', 'addopts =', '  -q', '  --reruns 2')), 1);
  assert.equal(count(t, 'tox.ini', lines('[testenv]', 'commands = pytest --retries 2')), 1);
  assert.equal(count(t, 'backend/setup.cfg', lines('[tool:pytest]', 'reruns = 2')), 1);
});

test('a focused test is rejected, and so is a setting that allows it', (t) => {
  for (const text of ["it.only('x', () => {});", "describe.only('x', () => {});", "test.describe.only('x', () => {});"]) {
    assert.deepEqual(rules(t, { [UI]: `${text}\n` }), [`${UI} only x`], text);
  }
  assert.equal(count(t, UI, "test('x', { only: true }, () => {});\n"), 1);
  assert.equal(count(t, 'frontend/vite.config.ts', 'export default { test: { allowOnly: true } };\n'), 1);
  assert.equal(count(t, 'frontend/package.json', '{ "scripts": { "test": "vitest run --allowOnly" } }\n'), 1);
});

test('every kind of bounded poll counts as a sleep', (t) => {
  const library = "import { waitFor as until } from '@testing-library/react';\nawait until(check);\n";
  const polls = [library, 'await vi.waitFor(check);', 'await expect.poll(read).toBe(1);', 'await expect(check).toPass();'];
  for (const text of polls) assert.deepEqual(rules(t, { [UI]: text }), [`${UI} sleep <module>`], text);
  assert.equal(count(t, UI, 'function waitFor() {}\nwaitFor();\n'), 0);
  const titled = 'test(`at ${width}px`, async () => expect.poll(read));\n';
  assert.deepEqual(rules(t, { [UI]: titled }), [`${UI} sleep at \${width}px`]);
});

test('a timer is no sleep while fake timers are on', (t) => {
  const timer = 'setTimeout(done, 50);';
  assert.equal(count(t, UI, `vi.useFakeTimers();\n${timer}\nsetInterval(done, 50);\n`), 0);
  assert.equal(count(t, UI, `describe('x', () => { beforeEach(() => { vi.useFakeTimers(); }); it('y', () => { ${timer} }); });\n`), 0);
  assert.equal(count(t, UI, `it('y', () => { vi.useFakeTimers(); }); it('z', () => { ${timer} });\n`), 1);
  assert.equal(count(t, UI, `vi.useFakeTimers();\nvi.useRealTimers();\n${timer}\n`), 1);
  assert.equal(count(t, UI, `vi.useFakeTimers({ toFake: ['Date'] });\n${timer}\n`), 1);
  assert.equal(count(t, UI, 'setInterval(done, 50);\n'), 1);
});

test('a test context belongs to its callback, and data rows are no context', (t) => {
  assert.equal(count(t, UI, "it('x', (row) => row.skip());\nconst other = (row) => row.skip();\n"), 1);
  assert.equal(count(t, UI, "it.each(rows)('x', (row) => row.skip());\n"), 0);
  assert.equal(count(t, UI, "it.for(rows)('x', (row, context) => context.skip());\n"), 1);
});

test('the allow list covers one violation per line, needs a reason, and only shrinks', (t) => {
  const text = lines('import time', 'def wait():', '    time.sleep(1)', '    time.sleep(2)');
  const violations = findViolations(plant(t, { [PYTHON]: text }));
  const entry = `${PYTHON} | wait | sleep | polls a thread\n`;
  assert.equal(findProblems(violations, '').length, 2);
  assert.equal(findProblems(violations, entry).length, 1);
  assert.deepEqual(findProblems(violations, entry + entry), []);
  assert.match(findProblems(violations, entry.repeat(3))[0], new RegExp(`^${ALLOW_LIST}:3: .*remove the line`));
  assert.match(findProblems([], `${PYTHON} | wait | sleep |\n`)[0], /write it as/);
});

test('server tests, helpers, settings and scripts follow the same rules', (t) => {
  assert.equal(count(t, 'server/src/app/planted.test.ts', 'setTimeout(done, 50);\n'), 1);
  assert.equal(count(t, 'server/src/test/helpers.ts', 'setTimeout(done, 50);\n'), 1);
  assert.equal(count(t, 'server/src/app/planted.ts', 'setTimeout(done, 50);\n'), 0);
  assert.equal(count(t, 'server/vitest.config.ts', 'export default { test: { retry: 3 } };\n'), 1);
  assert.equal(count(t, 'server/package.json', '{ "scripts": { "test": "vitest run --retry=2" } }\n'), 1);
});

test('a trial may wait for real, and a test next to it may not', (t) => {
  const waits = 'setTimeout(done, 50);\n';
  assert.equal(count(t, 'server/src/test/trial/executorTrial.ts', waits), 0);
  assert.equal(count(t, 'server/src/test/trial/report.test.ts', waits), 1);
  assert.equal(count(t, 'server/src/test/trials.ts', waits), 1);
});
