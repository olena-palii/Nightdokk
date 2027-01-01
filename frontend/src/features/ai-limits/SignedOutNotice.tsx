import { useState } from 'react';
import type { ProviderId } from '@/domain/types';
import { Button } from '@/ui';

export interface SignedOutNoticeProps {
  provider: ProviderId;
  isTrying: boolean;
  onTryAgain?: (provider: ProviderId) => Promise<void>;
}

export function SignedOutNotice({ provider, isTrying, onTryAgain }: SignedOutNoticeProps) {
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);

  if (isTrying) return <p className="text-style-caption text-text-secondary">Signed out before. The next work tries the new sign-in.</p>;

  const tryAgain = async () => {
    setSending(true);
    setFailed(false);
    try {
      await onTryAgain?.(provider);
    } catch {
      setFailed(true);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex flex-col items-start gap-1.5 text-style-caption text-text-secondary">
      <p>Signed out. Its work waits until you sign in:</p>
      <code className="text-style-code">npm run auth:{provider}</code>
      <p>Signed in another way?</p>
      <Button size="sm" disabled={sending} aria-label={`Try again with ${provider}`} onClick={() => void tryAgain()}>
        Try again
      </Button>
      {failed && <p role="alert">Nightdokk could not be told. Press the button again.</p>}
    </div>
  );
}
