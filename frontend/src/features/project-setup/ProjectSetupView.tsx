import type { ReactNode } from 'react';
import { useProjectSetupStore } from '@/store/projectSetup';
import { useProjectsStore } from '@/store/projects';
import { EmptyState, PageHeader, Select } from '@/ui';
import { HelperAgents } from '@/features/helper-agents/HelperAgents';
import { Card } from './Card';
import { LeadPart, ManagersPart } from './RolePart';
import { WhoDecides } from './WhoDecides';

interface ProjectSetupViewProps {
  back: ReactNode;
  projectId: string;
  onProject: (projectId: string) => void;
}

export function ProjectSetupView({ back, projectId, onProject }: ProjectSetupViewProps) {
  const { projects } = useProjectsStore();
  const { setupOf, update } = useProjectSetupStore();
  const project = projects.find(({ id }) => id === projectId);
  const setup = setupOf(projectId);
  return (
    <div className="space-y-6">
      {back}
      <PageHeader title="Project setup" />
      {project ? (
        <div key={project.id} className="space-y-4">
          <label className="flex items-center gap-2 text-style-body">
            <span className="text-text-muted">Project</span>
            <Select
              aria-label="Project"
              className="w-80 max-w-full min-w-0"
              value={project.id}
              options={projects.map(({ id, name }) => ({ value: id, label: name }))}
              onChange={onProject}
            />
          </label>
          <WhoDecides value={setup.decides} onChange={(decides) => update(project.id, { decides })} />
          <LeadPart value={setup.lead} projectId={project.id} onChange={(lead) => update(project.id, { lead })} />
          <ManagersPart value={setup.managers} projectId={project.id} onChange={(managers) => update(project.id, { managers })} />
          <Card title="Helper agents" note="The lead and the managers of boards call them for one job.">
            <HelperAgents helpers={setup.helpers} projectId={project.id} onChange={(helpers) => update(project.id, { helpers })} />
          </Card>
        </div>
      ) : (
        <EmptyState>There is no such project.</EmptyState>
      )}
    </div>
  );
}
