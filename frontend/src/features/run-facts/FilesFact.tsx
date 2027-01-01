import { useEffect, useState } from 'react';
import { CopyButton } from '@/features/agents/CopyButton';
import { Fact } from '@/features/agents/Fact';
import { messageOf } from '@/features/sending/useSending';
import { useSessionFilesStore } from '@/store/sessionFiles';

export interface FilesOf {
  sessionId: string;
  changedAt: string | null;
}

interface Answer {
  of: string;
  path: string | null;
  problem: string | null;
}

export function FilesFact({ sessionId, changedAt }: FilesOf) {
  const { readPath } = useSessionFilesStore();
  const [answer, setAnswer] = useState<Answer | null>(null);
  useEffect(() => {
    let current = true;
    const show = (path: string | null, problem: string | null) => {
      if (current) setAnswer({ of: sessionId, path, problem });
    };
    readPath(sessionId).then(
      (path) => show(path, null),
      (error: unknown) => show(null, messageOf(error)),
    );
    return () => {
      current = false;
    };
  }, [readPath, sessionId, changedAt]);

  const { path, problem } = answer?.of === sessionId ? answer : { path: null, problem: null };
  const missing = problem === null ? 'None now' : `The path could not be read: ${problem}`;
  return (
    <Fact label="Files">
      {path === null ? (
        <span className="text-text-muted">{answer?.of === sessionId ? missing : 'Loading…'}</span>
      ) : (
        <span className="text-style-code break-all">
          {path} <CopyButton key={path} label="Copy path of the files" getText={() => path} iconOnly="inline" />
        </span>
      )}
    </Fact>
  );
}
