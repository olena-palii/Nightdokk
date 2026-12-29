import { useState } from 'react';
import type { ProjectDoc } from '@/domain/projectDocs';
import { VaultTree } from '@/features/vault-tree/VaultTree';
import { Panel } from '@/ui';
import { DocStateBadge } from './DocText';
import type { ListedDocs } from './useOpenDocs';

interface DocsListProps {
  listed: readonly ListedDocs[];
  openProjectId: string | null;
  shown: ProjectDoc | null;
  onOpen: (projectId: string, path: string) => void;
}

const entryId = (projectId: string, path: string) => `${projectId}/${path}`;

export function DocsList({ listed, openProjectId, shown, onOpen }: DocsListProps) {
  const [query, setQuery] = useState('');
  const several = listed.length > 1;
  const entries = listed.flatMap(({ project, docs }) =>
    docs.map((doc) => ({
      ...doc,
      id: entryId(project.id, doc.path),
      path: several ? `${project.name.replaceAll('/', ' ')}/${doc.path}` : doc.path,
      projectId: project.id,
      file: doc.path,
    })),
  );
  const entryOf = (id: string) => entries.find((entry) => entry.id === id);
  return (
    <Panel padding="sm">
      <VaultTree
        label="Documents"
        noun="document"
        top={listed[0]?.project.name ?? ''}
        searchTitle="Words find titles and files"
        startsOpen={({ id }) => !several || entryOf(id)?.projectId === openProjectId}
        notes={entries}
        selectedId={shown && openProjectId ? entryId(openProjectId, shown.path) : null}
        query={query}
        onQueryChange={setQuery}
        onSelectNote={(id) => {
          const entry = entryOf(id);
          if (entry) onOpen(entry.projectId, entry.file);
        }}
        markOf={(id) => <DocStateBadge state={entryOf(id)?.state ?? 'same'} />}
      />
    </Panel>
  );
}
