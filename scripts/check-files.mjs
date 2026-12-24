import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function newlineProblems(files, read = readFileSync) {
  return files.flatMap((file) => {
    const bytes = read(file);
    if (bytes.length === 0 || bytes.includes(0)) return [];
    return bytes[bytes.length - 1] === 0x0a ? [] : [`${file}: add a newline at the end`];
  });
}

const PARSE = [
  'import sys, tomllib, yaml',
  'for name in sys.argv[1:]:',
  '    try:',
  "        with open(name, 'rb') as f:",
  "            tomllib.load(f) if name.endswith('.toml') else list(yaml.safe_load_all(f))",
  '    except Exception as error:',
  "        print(f'{name}: ' + ' '.join(str(error).split()))",
].join('\n');

export function cssCommentProblems(files, read = readFileSync) {
  return files
    .filter((file) => file.endsWith('.css'))
    .flatMap((file) => {
      const code = String(read(file)).replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, '""');
      const at = code.indexOf('/*');
      return at === -1 ? [] : [`${file}:${code.slice(0, at).split('\n').length}: CSS carries no comments`];
    });
}

export function configProblems(files) {
  const configs = files.filter((file) => /\.(ya?ml|toml)$/.test(file));
  if (configs.length === 0) return [];
  const result = spawnSync('uv', ['run', '--project', 'backend', '--frozen', 'python', '-c', PARSE, ...configs], {
    encoding: 'utf8',
  });
  if (result.error) return [`could not run uv: ${result.error.message}`];
  const problems = result.stdout.split('\n').filter(Boolean);
  if (result.status !== 0) problems.push(result.stderr.trim());
  return problems;
}

function whitespaceProblems() {
  const empty = spawnSync('git', ['hash-object', '-t', 'tree', '--stdin'], { input: '', encoding: 'utf8' });
  const result = spawnSync('git', ['diff', '--check', empty.stdout.trim()], { encoding: 'utf8' });
  return result.status === 0 ? [] : [result.stdout.trim()];
}

function trackedFiles() {
  const result = spawnSync('git', ['ls-files', '-z'], { encoding: 'utf8' });
  return result.stdout.split('\0').filter(Boolean);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const all = process.argv[2] === '--all';
  const files = all ? trackedFiles() : process.argv.slice(2);
  const problems = [
    ...(all ? whitespaceProblems() : []),
    ...newlineProblems(files),
    ...cssCommentProblems(files),
    ...configProblems(files),
  ];
  if (problems.length > 0) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
}
