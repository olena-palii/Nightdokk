import type { ConnectionsPort } from '../core/providers.ts';
import type { Time } from '../core/time.ts';

export class PretendConnections implements ConnectionsPort {
  isSteady = true;
  isDown = false;
  isChecking = false;
  brokeAt: Time | null = null;
  duringLook: () => unknown = () => undefined;
  readonly checked = new Set<string>();
  readonly looked: string[] = [];
  readonly started: string[] = [];

  noteStart(provider: string): void {
    this.started.push(provider);
  }

  check(providers: Iterable<string>): void {
    for (const provider of providers) this.checked.add(provider);
  }

  async checkNow(provider: string): Promise<boolean> {
    if (this.isChecking) return false;
    this.looked.push(provider);
    await this.duringLook();
    return true;
  }

  holds(): boolean {
    return this.isSteady && !this.isDown;
  }

  brokeSince(_: string, moment: Time): boolean {
    return this.brokeAt !== null && this.brokeAt > moment;
  }
}
