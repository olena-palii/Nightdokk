import { useState, type ReactNode } from 'react';
import { formatAgo } from '@/domain/format';
import { minutesSince } from '@/domain/remoteAccess';
import { versionNote, type RunningVersion } from '@/domain/updates';
import { useInstallationStore } from '@/store/installation';
import { useUpdatesStore } from '@/store/updates';
import { Button, TitledPanel, useNow } from '@/ui';
import { InstallPanel } from './InstallPanel';
import { VersionLabel } from './VersionLabel';

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 px-4 py-3 sm:grid-cols-[10rem_1fr] sm:gap-4">
      <dt className="text-style-subheading">{name}</dt>
      <dd className="text-style-body min-w-0">{children}</dd>
    </div>
  );
}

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

function Version({ version, checkButton }: { version: RunningVersion; checkButton: ReactNode }) {
  const now = useNow();
  return (
    <TitledPanel title="Version">
      <dl className="divide-y divide-divider">
        <Fact name="Current version">
          {version.commit ? <span className="text-style-code break-all">{version.commit}</span> : 'Unknown'}
        </Fact>
        <Fact name="Status">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-semibold">
                <VersionLabel version={version} />
              </p>
              <p className="text-style-caption">{versionNote(version)}</p>
            </div>
            {version.commit ? checkButton : null}
          </div>
        </Fact>
        <Fact name="Last successful check">
          {version.checked_at ? formatAgo(minutesSince(version.checked_at, now)) : 'None since Nightdokk started'}
        </Fact>
      </dl>
    </TitledPanel>
  );
}

function MissingCommits({ version }: { version: RunningVersion }) {
  const { missing, behind } = version;
  return (
    <TitledPanel title="Missing commits">
      <ul className="divide-y divide-divider">
        {missing.map(({ commit, short_commit, title }) => (
          <li key={commit} className="flex items-baseline gap-3 px-4 py-3">
            <span className="text-style-code shrink-0">{short_commit}</span>
            <span className="text-style-body min-w-0 wrap-anywhere">{title}</span>
          </li>
        ))}
        {behind > missing.length ? (
          <li className="text-style-caption px-4 py-3">
            The newest {missing.length} of {behind} commits.
          </li>
        ) : null}
      </ul>
    </TitledPanel>
  );
}

function VersionFacts({ checkButton }: { checkButton: ReactNode }) {
  const { version } = useUpdatesStore();
  const { installation } = useInstallationStore();
  if (version.status === 'loading') return <p className="text-style-caption">Loading…</p>;
  if (version.status === 'unavailable') {
    if (installation.status === 'restarting') return null;
    return (
      <p role="alert" className="text-style-body text-danger-text">
        The version is unavailable: {version.reason}
      </p>
    );
  }
  return (
    <>
      <Version version={version.value} checkButton={checkButton} />
      {version.value.missing.length > 0 ? <MissingCommits version={version.value} /> : null}
    </>
  );
}

export function UpdatePanel() {
  const { checking, problem, check } = useCheck();
  return (
    <div className="space-y-4">
      <InstallPanel />
      {problem === null ? null : (
        <p role="alert" className="text-style-body text-danger-text">
          Your last check failed: {problem}
        </p>
      )}
      <VersionFacts
        checkButton={
          <Button disabled={checking} onClick={check}>
            {checking ? 'Checking…' : 'Check now'}
          </Button>
        }
      />
    </div>
  );
}
