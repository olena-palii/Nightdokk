import { useState, type ComponentProps, type ReactNode } from 'react';
import {
  configPath,
  hasProblems,
  newProjectProblems,
  projectPath,
  suggestFolder,
  suggestKey,
  type NewProjectProblems,
} from '@/domain/newProject';

import type { ThemePaletteId } from '@/styles/theme';
import { Button, CodeTag, Input, PalettePicker, Select } from '@/ui';
import { useProjectSetupStore } from '@/store/projectSetup';
import { useProjectsStore } from '@/store/projects';

type Field = keyof NewProjectProblems;

interface FieldProps {
  id: string;
  label: string;
  problem: string | undefined;
  hint?: ReactNode;
  children: (describedBy: string | undefined) => ReactNode;
}

function FormField({ id, label, problem, hint, children }: FieldProps) {
  const describedBy = [problem ? `${id}-problem` : null, hint ? `${id}-hint` : null].filter(Boolean).join(' ');
  return (
    <div className="min-w-0 space-y-1">
      <label htmlFor={id} className="text-style-label block">
        {label}
      </label>
      {children(describedBy || undefined)}
      {problem && (
        <p id={`${id}-problem`} className="text-style-caption text-danger-text">
          {problem}
        </p>
      )}
      {hint && (
        <div id={`${id}-hint`} className="text-style-caption">
          {hint}
        </div>
      )}
    </div>
  );
}

function TextField({
  id,
  label,
  problem,
  hint,
  onValueChange,
  ...inputProps
}: Omit<FieldProps, 'children'> & Omit<ComponentProps<typeof Input>, 'id' | 'onChange'> & { onValueChange: (value: string) => void }) {
  return (
    <FormField id={id} label={label} problem={problem} hint={hint}>
      {(describedBy) => (
        <Input
          id={id}
          aria-invalid={problem ? true : undefined}
          aria-describedby={describedBy}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => onValueChange(event.target.value)}
          {...inputProps}
        />
      )}
    </FormField>
  );
}

const STANDARD = '';

function StartLike({ value, onChange }: { value: string; onChange: (projectId: string) => void }) {
  const { projects } = useProjectsStore();
  return (
    <div className="min-w-0 space-y-1">
      <span className="text-style-label block">Start like</span>
      <Select
        aria-label="Start like"
        className="w-full"
        value={value}
        options={[{ value: STANDARD, label: 'Standard setup' }, ...projects.map(({ id, name }) => ({ value: id, label: name }))]}
        onChange={onChange}
      />
      <p className="text-style-caption">Copies its setup once</p>
    </div>
  );
}

function CloneFooter({ folder }: { folder: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-divider pt-3 sm:col-span-2 xl:col-span-4">
      <p className="text-style-caption flex flex-wrap items-center gap-1">
        Nightdokk clones the remote into <CodeTag>{projectPath(folder || '<folder>')}</CodeTag> and writes its config to{' '}
        <CodeTag>{configPath(folder || '<folder>')}</CodeTag>.
      </p>
      <Button type="submit" variant="primary" size="md">
        Clone project
      </Button>
    </div>
  );
}

export function NewProjectForm() {
  const { projects, projectClones, cloneProject } = useProjectsStore();
  const { startLike } = useProjectSetupStore();
  const [like, setLike] = useState(STANDARD);
  const [remote, setRemote] = useState('');
  const [folderEdit, setFolderEdit] = useState<string | null>(null);
  const [keyEdit, setKeyEdit] = useState<string | null>(null);
  const [paletteId, setPaletteId] = useState<ThemePaletteId | null>(null);
  const [shown, setShown] = useState<ReadonlySet<Field>>(new Set());

  const taken = {
    folders: [...projects.map((project) => project.id), ...projectClones.map((clone) => clone.folder)],
    keys: [...projects.map((project) => project.key), ...projectClones.map((clone) => clone.key)],
  };
  const folder = folderEdit ?? suggestFolder(remote);
  const key = keyEdit ?? suggestKey(folder, taken.keys);
  const input = { remote: remote.trim(), folder, key, paletteId };
  const problems = newProjectProblems(input, taken);
  const problem = (field: Field) => (shown.has(field) ? problems[field] : undefined);
  const show = (field: Field) => () => setShown((previous) => new Set(previous).add(field));

  return (
    <form
      aria-labelledby="projects-add-heading"
      noValidate
      className="grid gap-x-3 gap-y-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_8rem_auto]"
      onSubmit={(event) => {
        event.preventDefault();
        if (hasProblems(problems)) {
          setShown(new Set(['remote', 'folder', 'key']));
          return;
        }
        startLike(input.folder, like || null);
        cloneProject(input);
        setLike(STANDARD);
        setRemote('');
        setFolderEdit(null);
        setKeyEdit(null);
        setPaletteId(null);
        setShown(new Set());
      }}>
      <div className="sm:col-span-2 xl:col-span-1">
        <TextField
          id="new-project-remote"
          label="Git remote"
          problem={problem('remote')}
          hint="HTTPS or SSH"
          placeholder="git@host:owner/repo.git"
          value={remote}
          onValueChange={setRemote}
          onBlur={show('remote')}
          className="w-full"
        />
      </div>

      <TextField
        id="new-project-folder"
        label="Folder"
        problem={problem('folder')}
        hint="Lower case with dashes"
        value={folder}
        onValueChange={setFolderEdit}
        onBlur={show('folder')}
        className="w-full"
      />

      <TextField
        id="new-project-key"
        label="Key prefix"
        problem={problem('key')}
        hint={problems.key ? undefined : `Items like ${key}-123`}
        value={key}
        maxLength={8}
        onValueChange={setKeyEdit}
        onBlur={show('key')}
        className="w-full font-mono"
      />

      <div className="space-y-1">
        <span className="text-style-label block">Project color</span>
        <PalettePicker value={paletteId} onChange={setPaletteId} label="New project color" />
      </div>

      <StartLike value={like} onChange={setLike} />

      <CloneFooter folder={folder} />
    </form>
  );
}
