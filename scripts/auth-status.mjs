import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

export const AUTH_PROVIDERS = {
  claude: {
    volume: 'nightdokk-claude-state',
    target: '/home/agent/.claude',
    command: ['claude', 'auth', 'login'],
  },
  codex: {
    volume: 'nightdokk-codex-state',
    target: '/home/agent/.codex',
    command: ['codex', 'login', '--device-auth'],
  },
  antigravity: {
    volume: 'nightdokk-antigravity-state',
    target: '/home/agent/.gemini',
    command: ['agy', 'login', '--no-browser'],
  },
};

function parseClaudeStatus(raw) {
  try {
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start === -1 || end === -1) return { signedIn: false, details: '—' };
    const data = JSON.parse(raw.slice(start, end + 1));
    if (!data.loggedIn) return { signedIn: false, details: '—' };
    const plan = data.planTier || data.subscriptionType;
    const identity = data.email || data.authMethod || 'authenticated';
    return { signedIn: true, details: plan ? `${identity} (${plan})` : identity };
  } catch {
    return { signedIn: false, details: '—' };
  }
}

function parseCodexStatus(raw) {
  const line = raw
    .split('\n')
    .map((entry) => entry.trim())
    .find((entry) => /logged in/i.test(entry));
  if (!line || /not logged in/i.test(line)) return { signedIn: false, details: '—' };
  return { signedIn: true, details: line.replace(/^Logged in using\s+/i, '') || line };
}

export function readSignIns(output) {
  const section = (tag, nextTag) => {
    const from = output.indexOf(tag);
    if (from === -1) return '';
    const start = from + tag.length;
    const to = nextTag ? output.indexOf(nextTag, start) : output.length;
    return output.slice(start, to === -1 ? output.length : to).trim();
  };

  const agySignedIn = section('@@AGY@@', null) === 'OK';
  return {
    claude: parseClaudeStatus(section('@@CLAUDE@@', '@@CODEX@@')),
    codex: parseCodexStatus(section('@@CODEX@@', '@@AGY@@')),
    antigravity: { signedIn: agySignedIn, details: agySignedIn ? 'Google account' : '—' },
  };
}

export function probeSignIns(image) {
  const mounts = Object.values(AUTH_PROVIDERS).flatMap((cfg) => ['--mount', `type=volume,src=${cfg.volume},dst=${cfg.target},ro=true`]);
  const probe = [
    'echo "@@CLAUDE@@"; claude auth status 2>/dev/null || true',
    'echo "@@CODEX@@"; codex login status 2>&1 || true',
    'echo "@@AGY@@"; agy login --status >/dev/null 2>&1 && echo "OK" || echo "NO"',
  ].join('; ');
  const result = spawnSync('podman', ['run', '--rm', '--userns=keep-id:uid=1000,gid=1000', ...mounts, image, '/bin/bash', '-c', probe], {
    encoding: 'utf8',
  });
  if (result.error) {
    console.error(`Failed to run podman: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) {
    if (result.stderr) process.stderr.write(result.stderr);
    process.exit(result.status ?? 1);
  }
  return readSignIns(result.stdout || '');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const image = process.argv[2];
  if (!image) {
    console.error('Usage: node scripts/auth-status.mjs <image>');
    process.exit(2);
  }
  const signIns = probeSignIns(image);
  console.log(JSON.stringify(Object.entries(signIns).map(([provider, { signedIn }]) => ({ provider, signed_in: signedIn }))));
}
