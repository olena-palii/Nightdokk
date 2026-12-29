import { RecordLink } from '@/features/linked-text/LinkedText';
import { ProjectLabel } from '@/features/projects/ProjectLabel';
import { BackRow, EmptyState, PageHeader, Panel, Select, useMediaQuery } from '@/ui';
import { DocsList } from './DocsList';
import { DocText } from './DocText';
import { useOpenDocs, type DocAddress } from './useOpenDocs';

const MAIN = 'main';

type OpenDocs = ReturnType<typeof useOpenDocs>;

export interface ProjectDocsViewProps {
  address: DocAddress;
  onOpen: (address: DocAddress) => void;
}

function BranchChoice({ open, onOpen }: { open: OpenDocs; onOpen: ProjectDocsViewProps['onOpen'] }) {
  const { listed, project, branches, branch, path } = open;
  if (!project) return null;
  return (
    <>
      {listed.length > 1 ? <ProjectLabel projectId={project.id} /> : null}
      <Select
        aria-label="Branch"
        className="max-w-full min-w-0"
        value={branch?.name ?? MAIN}
        options={[MAIN, ...branches.map(({ name }) => name)].map((name) => ({ value: name, label: name }))}
        onChange={(name) => onOpen({ projectId: project.id, branch: name === MAIN ? null : name, path })}
      />
    </>
  );
}

function BranchNote({ branch, docs }: Pick<OpenDocs, 'branch' | 'docs'>) {
  if (!branch) return null;
  const changed = docs.filter(({ state }) => state !== 'same').length;
  return (
    <p className="text-style-caption">
      <RecordLink to={{ page: 'run', runId: branch.runId, tab: null }}>{branch.runId}</RecordLink> works on this branch.{' '}
      {changed === 1 ? '1 document differs' : `${String(changed)} documents differ`} from main.
    </p>
  );
}

function OpenedText({ open }: { open: OpenDocs }) {
  const { doc, docs, project, branch } = open;
  const shownBranch = branch?.name ?? null;
  if (doc && project)
    return (
      <DocText key={`${project.id} ${shownBranch ?? MAIN} ${doc.path}`} doc={doc} docs={docs} projectId={project.id} branch={shownBranch} />
    );
  return (
    <Panel>
      <EmptyState>
        {docs.length === 0 ? 'This project has no documents yet.' : `There is no such document on ${shownBranch ?? MAIN}.`}
      </EmptyState>
    </Panel>
  );
}

function useShownParts({ path, asked, project, listed }: OpenDocs) {
  const sideBySide = useMediaQuery('(min-width: 768px)');
  const showsText = sideBySide || path !== null;
  const current = showsText || listed.length === 1 ? project : asked;
  return { showsText, showsList: sideBySide || path === null, current };
}

export function ProjectDocsView({ address, onOpen }: ProjectDocsViewProps) {
  const open = useOpenDocs(address);
  const { showsText, showsList, current } = useShownParts(open);
  const { project, branch, docs, doc, listed } = open;
  if (!project) return <EmptyState>There are no projects yet.</EmptyState>;

  const openDoc = (projectId: string, path: string | null) =>
    onOpen({ projectId, branch: projectId === project.id ? (branch?.name ?? null) : null, path });
  return (
    <section aria-label="Project docs" className="space-y-4">
      {showsList ? null : <BackRow destination="Project docs" onBack={() => openDoc(project.id, null)} />}
      <PageHeader title="Project docs" actions={current ? <BranchChoice open={open} onOpen={onOpen} /> : null} />
      <BranchNote branch={branch} docs={docs} />
      <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-[15rem_minmax(0,1fr)]">
        {showsList ? (
          <DocsList
            key={listed.map((item) => item.project.id).join(' ')}
            listed={listed}
            openProjectId={current?.id ?? null}
            shown={showsText ? doc : null}
            onOpen={openDoc}
          />
        ) : null}
        {showsText ? <OpenedText open={open} /> : null}
      </div>
    </section>
  );
}
