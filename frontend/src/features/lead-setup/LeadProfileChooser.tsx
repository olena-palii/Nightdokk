import { useState } from 'react';
import { copyNameProblem, type LeadProfile } from '@/domain/leadSetup';
import { useCompanyChange } from '@/features/company-change/useCompanyChange';
import type { PrototypeProject } from '@/domain/types';
import { useLeadSetupStore } from '@/store/leadSetup';
import { useProjectsStore } from '@/store/projects';
import { Button, Input, Panel, Select } from '@/ui';

const names = new Intl.ListFormat('en');

function CopyForm({ projectId }: { projectId: string }) {
  const { profiles, copy } = useLeadSetupStore();
  const [name, setName] = useState('');
  const problem = copyNameProblem(name, profiles);
  return (
    <form
      className="mt-2 space-y-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (problem) return;
        copy(projectId, name);
        setName('');
      }}>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="Name of the new lead profile"
          placeholder="Name of the new profile"
          className="min-w-0 flex-1 basis-56"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Button type="submit" disabled={problem !== null}>
          Save as profile
        </Button>
      </div>
      {name.trim() && problem ? (
        <p role="alert" className="text-style-caption text-danger-text">
          {problem}
        </p>
      ) : null}
    </form>
  );
}

export function LeadProfileChooser({ project }: { project: PrototypeProject }) {
  const { profiles, profileOf, choose } = useLeadSetupStore();
  const { projects } = useProjectsStore();
  const { name, model } = profileOf(project.id);
  const company = useCompanyChange<LeadProfile>(model, 'lead', (next) => choose(project.id, next.name));
  const others = projects.filter(({ id }) => id !== project.id && profileOf(id).name === name).map((other) => other.name);
  return (
    <Panel padding="md" className="space-y-3">
      <h2 className="text-style-heading">Lead profile</h2>
      <Select
        aria-label="Lead profile"
        className="w-80 max-w-full"
        value={name}
        options={profiles.map((profile) => ({ value: profile.name, label: profile.name }))}
        onChange={(next) => {
          const chosen = profiles.find((profile) => profile.name === next);
          if (chosen) company.change(chosen);
        }}
      />
      <p className="text-style-caption [overflow-wrap:anywhere]">
        {project.name} uses this profile.{' '}
        {others.length ? `A change counts at once for ${names.format(others)} too.` : 'No other project uses it.'}
      </p>
      <details className="text-style-caption">
        <summary className="cursor-pointer hover:text-heading">Copy {name} under a new name</summary>
        <CopyForm projectId={project.id} />
      </details>
      {company.question}
    </Panel>
  );
}
