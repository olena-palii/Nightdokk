import { Check, Copy, LoaderCircle } from 'lucide-react';
import { useEffect, useState, type SyntheticEvent } from 'react';
import type { ProviderId } from '@/domain/types';
import { Button, Input, copyText } from '@/ui';

const CODEX_CODE = 'WXYZ-1234';
const CODEX_SIGNS_IN_AFTER_MS = 3000;
const WRONG_CODES = ['wrong', 'old'];

const STEPS: Record<ProviderId, { url: string; open: string; paste?: { step: string; field: string } }> = {
  claude: {
    url: 'https://claude.ai/',
    open: 'Open the page of Claude and sign in',
    paste: { step: 'Paste the code that it shows', field: 'Code' },
  },
  codex: { url: 'https://auth.openai.com/', open: 'Open the page of OpenAI' },
  antigravity: {
    url: 'https://accounts.google.com/',
    open: 'Open the page of Google and choose your account',
    paste: { step: 'Paste the code, or the address of the last page', field: 'Code or address' },
  },
};

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const Icon = copied ? Check : Copy;
  return (
    <Button aria-label={copied ? 'Copied' : label} title={copied ? 'Copied' : label} onClick={() => void copyText(text).then(setCopied)}>
      <Icon size={16} aria-hidden />
    </Button>
  );
}

function CodeForm({ field, onCode }: { field: string; onCode: (code: string) => void }) {
  const [code, setCode] = useState('');
  const send = (event: SyntheticEvent) => {
    event.preventDefault();
    if (code.trim()) onCode(code.trim());
  };
  return (
    <form className="flex flex-wrap gap-2" onSubmit={send}>
      <Input
        aria-label={field}
        placeholder={field}
        className="min-w-0 flex-1 basis-40"
        value={code}
        onChange={(event) => setCode(event.target.value)}
      />
      <Button type="submit" variant="primary">
        Continue
      </Button>
    </form>
  );
}

function ShownCode({ url, onSignedIn }: { url: () => void; onSignedIn: () => void }) {
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    if (!opened) return;
    const timer = setTimeout(onSignedIn, CODEX_SIGNS_IN_AFTER_MS);
    return () => clearTimeout(timer);
  }, [opened, onSignedIn]);
  const open = () => {
    setOpened(true);
    url();
  };
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={open}>Open page</Button>
        <CopyButton text={STEPS.codex.url} label="Copy link" />
      </div>
      <p>2. Type this code there</p>
      <div className="flex flex-wrap items-center gap-3">
        <code className="text-style-title">{CODEX_CODE}</code>
        <CopyButton text={CODEX_CODE} label="Copy code" />
      </div>
      <p role="status" className="flex items-center gap-2 text-style-caption text-text-secondary">
        <LoaderCircle size={15} aria-hidden className="shrink-0 animate-spin motion-reduce:animate-none" />
        Waiting for you to finish there
      </p>
    </>
  );
}

export function WrongCode({ onTryAgain, onCancel }: { onTryAgain: () => void; onCancel: () => void }) {
  return (
    <>
      <p role="alert" className="text-danger-text">
        This code is wrong or too old.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={onTryAgain}>
          Try again
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </>
  );
}

export interface SignInStepsProps {
  provider: ProviderId;
  onSignedIn: () => void;
  onCancel: () => void;
}

function Steps({ provider, onSignedIn, onWrongCode }: Omit<SignInStepsProps, 'onCancel'> & { onWrongCode: () => void }) {
  const { url, open, paste } = STEPS[provider];
  const openPage = () => window.open(url, '_blank', 'noopener,noreferrer');
  return (
    <>
      <p>1. {open}</p>
      {paste ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={openPage}>Open page</Button>
            <CopyButton text={url} label="Copy link" />
          </div>
          <p>2. {paste.step}</p>
          <CodeForm field={paste.field} onCode={(code) => (WRONG_CODES.includes(code.toLowerCase()) ? onWrongCode() : onSignedIn())} />
        </>
      ) : (
        <ShownCode url={openPage} onSignedIn={onSignedIn} />
      )}
    </>
  );
}

export function SignInSteps({ provider, onSignedIn, onCancel }: SignInStepsProps) {
  const [wrong, setWrong] = useState(false);
  return (
    <div className="space-y-3 rounded-control bg-surface-muted p-3 text-style-body">
      {wrong ? (
        <WrongCode onTryAgain={() => setWrong(false)} onCancel={onCancel} />
      ) : (
        <>
          <Steps provider={provider} onSignedIn={onSignedIn} onWrongCode={() => setWrong(true)} />
          <Button onClick={onCancel}>Cancel</Button>
        </>
      )}
    </div>
  );
}
