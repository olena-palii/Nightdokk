import { useEffect, useState } from 'react';
import { CopyButton } from '@/features/agents/CopyButton';
import { Fact } from '@/features/agents/Fact';
import { messageOf } from '@/features/sending/useSending';
import { useSessionFilesStore } from '@/store/sessionFiles';

interface Answer {
  of: string;
  path: string | null;
  problem: string | null;
}

export function FilesFact({ sessionId }: { sessionId: string }) {
  const { watchPath } = useSessionFilesStore();
  const [answer, setAnswer] = useState<Answer | null>(null);
  useEffect(
    () =>
      watchPath(
        sessionId,
        (path) => setAnswer({ of: sessionId, path, problem: null }),
        (problem) => setAnswer((last) => ({ of: sessionId, path: last?.of === sessionId ? last.path : null, problem: messageOf(problem) })),
      ),
    [watchPath, sessionId],
  );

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
      {path !== null && problem !== null && (
        <p className="text-style-caption text-text-muted">This is the last known path. It could not be read again: {problem}</p>
      )}
    </Fact>
  );
}
