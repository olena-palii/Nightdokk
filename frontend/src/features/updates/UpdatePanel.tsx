import { useState } from 'react';
import type { RunningVersion } from '@/domain/updates';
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
  const [kept, setKept] = useState<RunningVersion | null>(null);
  const running = lastRead?.running_commit ?? null;
  const isOfRunning = running === null || lastVersion?.commit === running;
  if (isOfRunning && lastVersion !== kept) setKept(lastVersion);
  if (version.status === 'unavailable' && !isUpdating) return { version: null, problem: version.reason };
  return { version: isOfRunning ? lastVersion : kept, problem: null };
}

export function UpdatePanel() {
  const { checking, problem: checkProblem, check } = useCheck();
  const { version, problem } = useShownVersion();
  const { lastRead } = useInstallationStore();
  const { version: read } = useUpdatesStore();
  if (read.status === 'loading') return <p className="text-style-caption">Loading…</p>;
  return (
    <div className="space-y-4">
      {version === null && lastRead === null ? null : <VersionPanel shortCommit={version?.short_commit ?? null} />}
      <InstallPanel
        version={version}
        versionProblem={
          <>
            {problem === null ? null : <Problem>The version is unavailable: {problem}</Problem>}
            {checkProblem === null ? null : <Problem>Your last check failed: {checkProblem}</Problem>}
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
