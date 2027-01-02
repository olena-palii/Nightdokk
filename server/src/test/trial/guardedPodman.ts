import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { onPath } from '../onPath.ts';

const quoted = (text: string): string => `'${text.replaceAll("'", String.raw`'\''`)}'`;

const sourceOf = (podman: string, hanging: string): string => `#!/bin/sh
case "$*" in
  *nightdokk-claude-state*|*nightdokk-codex-state*|*nightdokk-antigravity-state*)
    echo "The trial may not use a sign-in volume" >&2
    exit 125 ;;
esac
while [ -e ${quoted(hanging)} ]; do sleep 0.2; done
exec ${quoted(podman)} "$@"
`;

export class GuardedPodman {
  readonly folder: string;
  readonly #hanging: string;

  constructor(folder: string) {
    this.folder = path.join(folder, 'bin');
    this.#hanging = path.join(folder, 'podman-hangs');
    mkdirSync(this.folder, { recursive: true });
    writeFileSync(path.join(this.folder, 'podman'), sourceOf(onPath('podman'), this.#hanging), { mode: 0o755 });
    this.goOn();
  }

  hang(): void {
    writeFileSync(this.#hanging, '');
  }

  goOn(): void {
    rmSync(this.#hanging, { force: true });
  }
}
