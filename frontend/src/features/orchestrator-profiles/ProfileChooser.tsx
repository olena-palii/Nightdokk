import { useState } from 'react';
import { canDeprecate } from '@/domain/profileMarks';
import { Button, Input, Panel, Select } from '@/ui';
import { useProfilesStore, type ProfilesStore } from '@/store/profiles';
import { profileChanges } from './profileChanges';
import { allProfileOptions } from './profileOptions';
import { DefaultOfNote, ProfileProjects } from '@/features/profile-projects/ProfileProjects';

const SHOWN_CHANGES = 6;

function MarkButtons({ profiles }: { profiles: ProfilesStore }) {
  const { current, marks, savedNames } = profiles;
  const { name } = current;
  if (marks.deprecated.includes(name)) return <Button onClick={() => profiles.restore(name)}>Restore</Button>;
  if (!savedNames.includes(name) || !canDeprecate(savedNames, marks, name)) return null;
  return <Button onClick={() => profiles.deprecate(name)}>Deprecate</Button>;
}

function SaveForm({ profiles, label }: { profiles: ProfilesStore; label: string }) {
  const [name, setName] = useState('');
  const valid = profiles.canSave(name);
  return (
    <form
      className="space-y-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!valid) return;
        profiles.save(name);
        setName('');
      }}>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-0 flex-1 basis-56 flex-col gap-1 text-style-caption">
          {label}
          <Input
            aria-label="Profile name"
            placeholder="Name of the new profile"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <Button type="submit" disabled={!valid}>
          Save as profile
        </Button>
      </div>
      {name.trim() && !valid ? (
        <p role="alert" className="text-style-caption text-danger-text">
          Choose a different profile name.
        </p>
      ) : null}
    </form>
  );
}

function UnsavedEdits({ draft, profiles }: { draft: NonNullable<ProfilesStore['draft']>; profiles: ProfilesStore }) {
  const changes = profileChanges(draft.base, draft.profile);
  return (
    <Panel as="section" padding="sm" aria-label="Unsaved edits" className="space-y-2 border-attention/35 bg-attention-soft">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-style-subheading text-attention-text">Unsaved edits to {draft.base.name}</h3>
      </div>
      <p className="text-style-caption text-text">No run uses them until you save them as a profile.</p>
      <ul aria-label="Changes" className="list-disc space-y-0.5 pl-5 text-style-caption text-text [overflow-wrap:anywhere]">
        {changes.slice(0, SHOWN_CHANGES).map((change) => (
          <li key={change}>{change}</li>
        ))}
        {changes.length > SHOWN_CHANGES ? <li>and {changes.length - SHOWN_CHANGES} more</li> : null}
      </ul>
      <SaveForm profiles={profiles} label="Save the edits as a new profile" />
    </Panel>
  );
}

function Edits({ profiles }: { profiles: ProfilesStore }) {
  const { current, draft } = profiles;
  if (draft && current === draft.profile) return <UnsavedEdits draft={draft} profiles={profiles} />;
  return (
    <>
      {draft ? (
        <p className="text-style-caption text-attention-text">
          A change to {current.name} replaces your unsaved edits to {draft.base.name}.
        </p>
      ) : null}
      <details className="text-style-caption">
        <summary className="cursor-pointer hover:text-heading">Copy {current.name} under a new name</summary>
        <div className="mt-2">
          <SaveForm profiles={profiles} label="Name of the copy" />
        </div>
      </details>
    </>
  );
}

export function ProfileChooser() {
  const profiles = useProfilesStore();
  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <h2 className="text-style-heading">Run profile</h2>
        <p className="text-style-caption">
          Everything below belongs to the profile you choose here. New runs start with the default one of their project.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          aria-label="Run profile"
          className="w-80 max-w-full"
          value={profiles.current.name}
          options={allProfileOptions(profiles)}
          onChange={profiles.setEditing}
        />
        <MarkButtons profiles={profiles} />
      </div>
      <DefaultOfNote />
      <ProfileProjects />
      <Edits profiles={profiles} />
    </div>
  );
}
