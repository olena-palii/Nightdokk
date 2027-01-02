import { appendFileSync, chmodSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { env } from 'node:process';
import { onTestFinished, vi } from 'vitest';
import { temporaryFolder } from './storedSession.ts';

const PROGRAM = `#!/bin/sh
here=$(dirname "$0")
echo "$*" >> "$here/calls"
[ -e "$here/down" ] && { echo 'Cannot connect to Podman' >&2; exit 125; }
[ -e "$here/stuck" ] && [ "$1" = rm ] && { echo 'rm is unhappy' >&2; exit 125; }
case "$1 $2" in
  'ps --quiet') ;;
  'ps '*) cat "$here/listed" ;;
  'image inspect') echo source=one ;;
  'create --name') echo proxy ;;
  'create '*) echo agent ;;
  'logs --follow' | 'logs --') echo '{"listening": 3128}' ;;
  'logs --tail') echo '{"refused": [{"host": "evil.example", "count": 2}], "more_hosts": 1}' ;;
  'container inspect') case "$4" in *NetworkSettings*) echo 10.89.0.2 ;; *) cat "$here/inspected" ;; esac ;;
  'container exists' | 'image exists') [ "$3" != gone ] && [ "$3" != localhost/gone:dev ] ;;
  'start --') [ "$3" != gone ] || { echo 'no such container' >&2; exit 125; } ;;
  'stats '*) echo 'agent|2000|5000|4096' ;;
  'run '*) echo one; echo two; [ -e "$here/silent" ] && exec sleep 50; echo three ;;
esac
`;

const LABELS =
  '"Labels": {"nightdokk.session_id": "$session", "nightdokk.node_id": "$node", "nightdokk.attempt_id": "$attempt", "nightdokk.egress": "net"}';

export function podmanOnPath(ids: { session: string; node: string; attempt: string }) {
  const folder = temporaryFolder();
  const at = (name: string): string => path.join(folder, name);
  const filled = (text: string): string => text.replace(/\$(session|node|attempt)/g, (_, name: keyof typeof ids) => ids[name]);
  writeFileSync(at('podman'), PROGRAM);
  chmodSync(at('podman'), 0o755);
  writeFileSync(at('calls'), '');
  writeFileSync(at('listed'), filled(`[{"Id": "agent", "State": "exited", "ExitCode": 3, ${LABELS}}]`));
  writeFileSync(
    at('inspected'),
    filled(`{"Id": "agent", "State": {"Status": "created", "Running": false, "ExitCode": 0}, "Config": {${LABELS}}}`),
  );
  vi.stubEnv('PATH', `${folder}${path.delimiter}${env.PATH ?? ''}`);
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  return {
    turnOff: () => appendFileSync(at('down'), ''),
    refuseRemovals: () => appendFileSync(at('stuck'), ''),
    keepSilent: () => appendFileSync(at('silent'), ''),
    calls: () => readFileSync(at('calls'), 'utf8').split('\n').slice(0, -1),
  };
}
