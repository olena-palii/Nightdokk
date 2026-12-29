import { ProjectLabel } from '@/features/projects/ProjectLabel';
import { BackRow, EmptyState, PageHeader, Panel, useMediaQuery } from '@/ui';
import { DocsList } from './DocsList';
import { DocText } from './DocText';
import { useOpenDocs, type DocAddress } from './useOpenDocs';

type OpenDocs = ReturnType<typeof useOpenDocs>;

export interface ProjectDocsViewProps {
  address: DocAddress;
  onOpen: (address: DocAddress) => void;
}

function OpenedText({ open: { doc, docs, project } }: { open: OpenDocs }) {
  if (doc && project) return <DocText key={`${project.id} ${doc.path}`} doc={doc} docs={docs} projectId={project.id} />;
  return (
    <Panel>
      <EmptyState>{docs.length === 0 ? 'This project has no documents yet.' : 'There is no such document.'}</EmptyState>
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
  const { project, doc, listed } = open;
  if (!project) return <EmptyState>There are no projects yet.</EmptyState>;

  return (
    <section aria-label="Project docs" className="space-y-4">
      {showsList ? null : <BackRow destination="Project docs" onBack={() => onOpen({ projectId: project.id, path: null })} />}
      <PageHeader title="Project docs" actions={current && listed.length > 1 ? <ProjectLabel projectId={current.id} /> : null} />
      <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-[15rem_minmax(0,1fr)]">
        {showsList ? (
          <DocsList
            key={listed.map((item) => item.project.id).join(' ')}
            listed={listed}
            openProjectId={current?.id ?? null}
            shown={showsText ? doc : null}
            onOpen={(projectId, path) => onOpen({ projectId, path })}
          />
        ) : null}
        {showsText ? <OpenedText open={open} /> : null}
      </div>
    </section>
  );
}
