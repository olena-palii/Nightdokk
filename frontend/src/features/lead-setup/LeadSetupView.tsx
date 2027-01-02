import type { ReactNode } from 'react';
import { useLeadSetupStore } from '@/store/leadSetup';
import { useProjectsStore } from '@/store/projects';
import { EmptyState, PageHeader } from '@/ui';
import { HelperAgents } from './HelperAgents';
import { LeadPart } from './LeadPart';
import { LeadProfileChooser } from './LeadProfileChooser';

export function LeadSetupView({ back, projectId }: { back: ReactNode; projectId: string }) {
  const { projects } = useProjectsStore();
  const { profileOf, update } = useLeadSetupStore();
  const project = projects.find(({ id }) => id === projectId);
  const profile = project && profileOf(project.id);
  return (
    <div className="space-y-6">
      {back}
      <PageHeader title="Lead setup" subtitle={project ? `How the lead of ${project.name} works.` : undefined} />
      {project && profile ? (
        <>
          <LeadProfileChooser project={project} />
          <LeadPart key={`lead ${profile.name}`} profile={profile} projectId={project.id} update={(patch) => update(profile.name, patch)} />
          <HelperAgents
            key={`helpers ${profile.name}`}
            profile={profile}
            projectId={project.id}
            update={(patch) => update(profile.name, patch)}
          />
        </>
      ) : (
        <EmptyState>There is no such project.</EmptyState>
      )}
    </div>
  );
}
