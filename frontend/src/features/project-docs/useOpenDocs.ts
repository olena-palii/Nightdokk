import type { PrototypeProject } from '@/domain/types';
import { docsOn, openedDoc, type ProjectDoc, type ProjectDocs } from '@/domain/projectDocs';
import { useProjectDocsStore } from '@/store/projectDocs';
import { useProjectsStore } from '@/store/projects';

export interface DocAddress {
  projectId: string | null;
  branch: string | null;
  path: string | null;
}

const NO_DOCS: Omit<ProjectDocs, 'projectId'> = { main: {}, branches: [] };
const MAIN_README = { branch: null, path: null };

export function useOpenDocs(address: DocAddress) {
  const { projectDocs } = useProjectDocsStore();
  const { projects, isProjectVisible } = useProjectsStore();
  const offered = projects.filter(({ id }) => isProjectVisible(id));
  const asked = offered.find(({ id }) => id === address.projectId) ?? null;
  const project = asked ?? offered[0] ?? null;
  const { branch: name, path } = asked ? address : MAIN_README;
  const docsOf = (id: string | undefined) => projectDocs.find((item) => item.projectId === id) ?? NO_DOCS;
  const { branches } = docsOf(project?.id);
  const branch = branches.find((item) => item.name === name) ?? null;
  const docs = docsOn(docsOf(project?.id), name);
  const listed = offered.map((item) => ({
    project: item,
    docs: item.id === project?.id ? docs : docsOn(docsOf(item.id), null),
  }));
  return { asked, project, branches, branch, path, docs, doc: openedDoc(docs, path), listed };
}

export interface ListedDocs {
  project: PrototypeProject;
  docs: readonly ProjectDoc[];
}
