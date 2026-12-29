import type { PrototypeProject } from '@/domain/types';
import { docsOf, openedDoc, type ProjectDoc } from '@/domain/projectDocs';
import { useProjectDocsStore } from '@/store/projectDocs';
import { useProjectsStore } from '@/store/projects';

export interface DocAddress {
  projectId: string | null;
  path: string | null;
}

export interface ListedDocs {
  project: PrototypeProject;
  docs: readonly ProjectDoc[];
}

export function useOpenDocs(address: DocAddress) {
  const { projectDocs } = useProjectDocsStore();
  const { projects, isProjectVisible } = useProjectsStore();
  const offered = projects.filter(({ id }) => isProjectVisible(id));
  const listed: ListedDocs[] = offered.map((project) => ({
    project,
    docs: docsOf(projectDocs.find(({ projectId }) => projectId === project.id) ?? { main: {} }),
  }));
  const asked = listed.find(({ project }) => project.id === address.projectId) ?? null;
  const { project, docs } = asked ?? listed[0] ?? { project: null, docs: [] };
  const path = asked ? address.path : null;
  return { asked: asked?.project ?? null, project, path, docs, doc: openedDoc(docs, path), listed };
}
