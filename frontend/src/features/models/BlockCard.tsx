import { Plus, Trash2 } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { listFor, withBlockList, withoutProject, type ModelBlock } from '@/domain/models';
import type { PrototypeProject } from '@/domain/types';
import { projectColor } from '@/styles/theme';
import { useModelsStore } from '@/store/models';
import { useProjectsStore } from '@/store/projects';
import { Button, ColorDot, Panel, Popover } from '@/ui';
import { ModelChips } from './ModelChips';
import { SlimButton } from './SlimButton';

const BLOCKS: Record<ModelBlock, { title: string; note: string }> = {
  runs: { title: 'Runs', note: 'Run agents and review agents' },
  managers: { title: 'Managers', note: 'Managers of boards' },
  lead: { title: 'Lead', note: 'The lead and its helper agents' },
};

function AddProject({ title, free, onAdd }: { title: string; free: readonly PrototypeProject[]; onAdd: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  if (free.length === 0) return null;
  const label = `Add a project to ${title}`;
  return (
    <>
      <Button ref={trigger} size="sm" variant="ghost" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Plus size={14} aria-hidden /> Add project
      </Button>
      <Popover open={open} anchor={trigger} onClose={() => setOpen(false)} align="start" role="group" aria-label={label}>
        <div className="flex min-w-48 flex-col p-1">
          {free.map((project) => (
            <Button
              key={project.id}
              size="sm"
              variant="ghost"
              className="justify-start! gap-2"
              onClick={() => {
                setOpen(false);
                onAdd(project.id);
              }}>
              <ColorDot color={projectColor(project.paletteId)} />
              {project.name}
            </Button>
          ))}
        </div>
      </Popover>
    </>
  );
}

export function BlockCard({ block }: { block: ModelBlock }) {
  const { settings, change } = useModelsStore();
  const { projects } = useProjectsStore();
  const headingId = useId();
  const { title, note } = BLOCKS[block];
  const own = settings.blocks[block].projects;
  const rows = projects.filter(({ id }) => Object.hasOwn(own, id));
  return (
    <Panel as="section" padding="md" aria-labelledby={headingId} className="space-y-3">
      <div>
        <h2 id={headingId} className="text-style-heading">
          {title}
        </h2>
        <p className="text-style-caption text-text-muted">{note}</p>
      </div>
      <Panel as="ul" className="divide-y divide-divider">
        <li className="flex flex-wrap items-center gap-x-4 gap-y-2 p-panel-sm">
          <span className="w-32 shrink-0 text-style-body text-text-secondary">All projects</span>
          <ModelChips
            name={`${title}, all projects`}
            models={listFor(settings, block)}
            keepOne
            onChange={(models) => change(withBlockList(settings, block, null, models))}
          />
        </li>
        {rows.map((project) => (
          <li key={project.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-panel-sm">
            <span className="inline-flex w-32 min-w-0 shrink-0 items-center gap-2 text-style-body text-text-secondary">
              <ColorDot color={projectColor(project.paletteId)} />
              <span className="truncate">{project.name}</span>
            </span>
            <div className="min-w-0 flex-1 basis-56">
              <ModelChips
                name={`${title}, ${project.name}`}
                models={listFor(settings, block, project.id)}
                keepOne
                onChange={(models) => change(withBlockList(settings, block, project.id, models))}
              />
            </div>
            <SlimButton
              className="ml-auto"
              aria-label={`Remove ${project.name} from ${title}`}
              onClick={() => change(withoutProject(settings, block, project.id))}>
              <Trash2 size={14} aria-hidden />
            </SlimButton>
          </li>
        ))}
      </Panel>
      <AddProject
        title={title}
        free={projects.filter(({ id }) => !Object.hasOwn(own, id))}
        onAdd={(id) => change(withBlockList(settings, block, id, listFor(settings, block)))}
      />
    </Panel>
  );
}
