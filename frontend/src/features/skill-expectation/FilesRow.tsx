import { useState } from 'react';
import { parsePaths, type SkillExpectation } from '@/domain/skillExpectation';
import { useProjectsStore } from '@/store/projects';
import { Badge, Input } from '@/ui';
import { ExpectationBadge } from './ExpectationBadge';
import { RuleRow } from './RuleRow';

type Paths = SkillExpectation['paths'];

function ProjectPaths({ name, paths, onChange }: { name: string; paths: readonly string[]; onChange: (paths: string[]) => void }) {
  const [text, setText] = useState(paths.join(', '));
  return (
    <label className="block space-y-1 text-style-caption">
      <span>{name}</span>
      <Input
        className="w-full"
        placeholder="e.g. src/ui, package.json"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          onChange(parsePaths(event.target.value));
        }}
      />
    </label>
  );
}

export function FilesRow({ paths, onChange }: { paths: Paths; onChange: (paths: Paths) => void }) {
  const { projects } = useProjectsStore();
  const named = projects.filter(({ id }) => (paths[id] ?? []).length > 0);
  return (
    <RuleRow
      label="Files"
      chosen={
        named.length === 0 ? (
          <Badge>All files</Badge>
        ) : (
          named.map(({ id, name }) => (
            <ExpectationBadge key={id} expected name={`${name}: ${paths[id]?.join(', ') ?? ''}`} className="max-w-full whitespace-normal" />
          ))
        )
      }>
      <p className="text-style-caption">Folders or files a run has to change, separated by commas. Leave a project empty for all files.</p>
      {projects.map(({ id, name }) => (
        <ProjectPaths key={id} name={name} paths={paths[id] ?? []} onChange={(next) => onChange({ ...paths, [id]: next })} />
      ))}
    </RuleRow>
  );
}
