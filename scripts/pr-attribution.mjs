import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dropAttribution } from './pr-description.mjs';

export function gh(args, { cwd, input } = {}) {
  return execFileSync('gh', args, { cwd, input, encoding: 'utf8', timeout: 30_000 });
}

export function stripAttribution(target, run) {
  const selector = target ? [target] : [];
  const { url, body } = JSON.parse(run(['pr', 'view', ...selector, '--json', 'url,body']));
  const cleaned = dropAttribution(body);
  if (cleaned === body) return null;
  run(['pr', 'edit', url, '--body-file', '-'], { input: cleaned });
  return url;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const url = stripAttribution(process.argv[2], gh);
  console.log(url ? `Removed attribution lines from ${url}` : 'The description has no attribution lines.');
}
