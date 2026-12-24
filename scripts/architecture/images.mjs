import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import os from 'node:os';
import { collect, FINGERPRINTS_FILE, README, viewImageOf } from './check.mjs';
import { MODEL_DIR, ROOT, VIEWS_FILE } from './model.mjs';
import { buildDocSection, buildViews, CONTAINERS, fingerprintOf, renderTableHtml, replaceDocSection } from './render.mjs';

const IMAGES_DIR = `${MODEL_DIR}/images`;
const GENERATED = [IMAGES_DIR, VIEWS_FILE, README];
const stage = process.argv.includes('--stage');

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf-8' });

const write = (relativePath, text) => {
  const absolute = path.join(ROOT, relativePath);
  if (fs.existsSync(absolute) && fs.readFileSync(absolute, 'utf-8') === text) return;
  fs.writeFileSync(absolute, text);
  console.info(`Wrote ${relativePath}`);
};

async function renderPng(html, file) {
  const { chromium } = createRequire(path.join(ROOT, 'frontend/package.json'))('@playwright/test');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ deviceScaleFactor: 2 });
    await page.setContent(html);
    await page.locator('#sheet').screenshot({ path: file });
  } finally {
    await browser.close();
  }
}

if (stage && git('diff', '--name-only', '--', ...GENERATED).trim()) {
  console.error(`${GENERATED.join(', ')} have edits that are not staged; stage or undo them, then commit again.`);
  process.exit(1);
}

const collected = await collect({ withoutViews: true });
const { model, edges, moduleEdges, tables } = collected;
fs.mkdirSync(path.join(ROOT, IMAGES_DIR), { recursive: true });
const fingerprintsPath = path.join(ROOT, FINGERPRINTS_FILE);
const stored = fs.existsSync(fingerprintsPath) ? JSON.parse(fs.readFileSync(fingerprintsPath, 'utf-8')) : {};
const fingerprints = { ...stored };

for (const [index, container] of CONTAINERS.entries()) {
  const html = renderTableHtml(tables[index], container.name);
  const imagePath = path.join(ROOT, IMAGES_DIR, container.image);
  fingerprints[container.image] = fingerprintOf(html);
  if (stored[container.image] !== fingerprints[container.image] || !fs.existsSync(imagePath)) {
    await renderPng(html, imagePath);
    console.info(`Wrote ${IMAGES_DIR}/${container.image}`);
  }
}
const changedViews = Object.entries(model.viewHashes).filter(
  ([id, hash]) => stored[viewImageOf(id)] !== hash || !fs.existsSync(path.join(ROOT, IMAGES_DIR, viewImageOf(id))),
);
if (changedViews.length > 0) {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'architecture-png-'));
  try {
    const filters = changedViews.flatMap(([id]) => ['-f', id]);
    execFileSync(
      path.join(ROOT, MODEL_DIR, 'node_modules/.bin/likec4'),
      ['export', 'png', MODEL_DIR, '-o', outDir, '--flat', '--light', '--seq', ...filters],
      { cwd: ROOT, stdio: 'ignore' },
    );
    for (const [id] of changedViews) {
      fs.copyFileSync(path.join(outDir, `${id}.png`), path.join(ROOT, IMAGES_DIR, viewImageOf(id)));
      console.info(`Wrote ${IMAGES_DIR}/${viewImageOf(id)}`);
    }
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
}
for (const [id, hash] of Object.entries(model.viewHashes)) fingerprints[viewImageOf(id)] = hash;
write(FINGERPRINTS_FILE, `${JSON.stringify(fingerprints, undefined, 2)}\n`);
write(VIEWS_FILE, buildViews(model, edges, moduleEdges));
write(README, replaceDocSection(fs.readFileSync(path.join(ROOT, README), 'utf-8'), buildDocSection(model, tables)));
if (stage) git('add', '--', ...GENERATED);
