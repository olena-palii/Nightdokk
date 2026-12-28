import { useState } from 'react';
import { goesOn } from '@/domain/installation';
import { useInstallationStore } from '@/store/installation';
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
  const { installation } = useInstallationStore();
  if (version.status === 'ready') return { version: version.value, problem: null };
  if (goesOn(installation)) return { version: lastVersion, problem: null };
  return { version: null, problem: version.status === 'unavailable' ? version.reason : null };
}

export function UpdatePanel() {
  const { checking, problem: checkProblem, check } = useCheck();
  const { version, problem } = useShownVersion();
  const { installation } = useInstallationStore();
  const { version: read } = useUpdatesStore();
  if (read.status === 'loading') return <p className="text-style-caption">Loading…</p>;
  return (
    <div className="space-y-4">
      {version === null && installation.status !== 'ready' ? null : (
        <VersionPanel shortCommit={version?.short_commit ?? null} installation={installation} />
      )}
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
