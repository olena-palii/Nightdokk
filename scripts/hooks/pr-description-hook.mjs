import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gh, stripAttribution } from '../pr-attribution.mjs';

const PR_COMMAND = /\bgh\s+pr\s+(?:create|edit)\b(?:\s+(\d+)\b)?/;
const PR_URL = /https:\/\/github\.com\/[^\s/"']+\/[^\s/"']+\/pull\/\d+/g;

export function handle(event, run = gh) {
  const command = PR_COMMAND.exec(event.tool_input?.command ?? '');
  if (!command) return;
  const target = event.tool_response?.stdout?.match(PR_URL)?.at(-1) ?? command[1];
  try {
    stripAttribution(target, (args, options) => run(args, { ...options, cwd: event.cwd }));
  } catch {}
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    handle(JSON.parse(readFileSync(0, 'utf8')));
  } catch {}
}
