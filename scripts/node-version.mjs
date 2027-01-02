import { readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

export function nodeProblem(folder, version = process.versions.node) {
  const { engines } = JSON.parse(readFileSync(path.join(folder, 'server/package.json'), 'utf8'));
  const needed = engines.node.replace(/^>=/, '');
  const [[major, minor], [neededMajor, neededMinor]] = [version, needed].map((text) => text.split('.').map(Number));
  if (major > neededMajor || (major === neededMajor && minor >= neededMinor)) return null;
  return `The new server needs Node ${needed} or newer, and this is ${version}. Install it from https://nodejs.org`;
}
