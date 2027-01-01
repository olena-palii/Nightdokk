import { useState, type ReactNode } from 'react';
import { useInstallationStore, useIsUpdating } from '@/store/installation';
import { useUpdatesStore } from '@/store/updates';
import { Button } from '@/ui';
import { InstallPanel } from './InstallPanel';
import { Problem } from './Problem';
import { VersionPanel } from './VersionPanel';

function useCheck() {
  const { checkNow } = useUpdatesStore();
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const check = async () => {
    setChecking(true);
    setProblem(null);
    try {
      await checkNow();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setChecking(false);
    }
  };

  return { checking, problem, check: () => void check() };
}

function useShownVersion() {
  const { version, lastVersion } = useUpdatesStore();
  const { lastRead } = useInstallationStore();
  const isUpdating = useIsUpdating();
  if (version.status === 'unavailable' && !isUpdating) return { version: null, problem: version.reason };
  const running = lastRead?.running_commit ?? lastVersion?.commit;
  return { version: lastVersion?.commit === running ? lastVersion : null, problem: null };
}

function VersionProblems({ problem, checkProblem }: { problem: string | null; checkProblem: string | null }) {
  return (
    <>
      {problem === null ? null : <Problem>The version is unavailable: {problem}</Problem>}
      {checkProblem === null ? null : <Problem>Your last check failed: {checkProblem}</Problem>}
    </>
  );
}

export function UpdatePanel({ note }: { note?: ReactNode }) {
  const { checking, problem: checkProblem, check } = useCheck();
  const { version, problem } = useShownVersion();
  const { lastRead } = useInstallationStore();
  const { version: read } = useUpdatesStore();
  const loading = read.status === 'loading' ? <p className="text-style-caption">Loading…</p> : null;
  if (loading && lastRead === null) return loading;
  return (
    <div className="space-y-4">
      {version === null && lastRead === null ? null : <VersionPanel shortCommit={version?.short_commit ?? null} />}
      <InstallPanel
        version={version}
        note={note}
        versionProblem={
          <>
            {loading}
            <VersionProblems problem={problem} checkProblem={checkProblem} />
          </>
        }
        checkButton={
          <Button disabled={checking} onClick={check}>
            {checking ? 'Checking…' : 'Check now'}
          </Button>
        }
      />
    </div>
  );
}
