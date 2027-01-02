import type { ProviderEvent } from '../core/providers.ts';
import type { Session } from '../core/session.ts';
import { shownSignIn } from '../core/signIns.ts';
import { showsOverload, showsWork } from '../core/startPace.ts';
import type { SignInRepositoryPort } from '../core/starts.ts';
import type { Time } from '../core/time.ts';

export function noteOutput(signIns: SignInRepositoryPort, session: Session, events: readonly ProviderEvent[], now: Time): void {
  const { id, provider } = session;
  const works = shownSignIn(events);
  if (works !== null) signIns.noteShown(id, provider, works);
  if (showsWork(events)) signIns.noteWork(id, provider);
  else if (showsOverload(events)) signIns.noteOverload(id, provider, now);
}
