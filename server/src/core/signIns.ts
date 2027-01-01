import { z } from 'zod';
import { model } from './model.ts';
import type { ProviderEvent } from './providers.ts';
import type { SignIn } from './starts.ts';

export const SignedOutReason = model({ kind: z.literal('signed_out'), provider: z.string() });

export const unknownSignIn = (provider: string): SignIn => ({ provider, shown_by: 0, works: null, signed_in_at: 0 });

export const isSignedOut = ({ works }: SignIn): boolean => works === false;

export const mayTry = (signIn: SignIn): boolean => !isSignedOut(signIn) || signIn.signed_in_at > signIn.shown_by;

function shownBy(event: ProviderEvent): boolean | null {
  switch (event.kind) {
    case 'stop':
      return event.stop === 'sign_in' ? false : null;
    case 'rate_limit':
      return event.overloaded ? null : true;
    case 'tool_call':
    case 'waiting_input':
    case 'completed':
      return true;
    default:
      return null;
  }
}

export function shownSignIn(events: readonly ProviderEvent[]): boolean | null {
  return events.map(shownBy).find((shown) => shown !== null) ?? null;
}
