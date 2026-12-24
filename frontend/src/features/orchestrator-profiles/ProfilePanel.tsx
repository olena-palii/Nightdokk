import { useState } from 'react';

import { canDeprecate } from '@/domain/profileMarks';
import { Badge, Button, cx, Input, Panel } from '@/ui';
import { useProfilesStore, type ProfilesStore } from '@/store/profiles';
import { profileChanges, profileFacts } from './profileChanges';
import type { OrchestratorProfile } from './profiles';

const SHOWN_CHANGES = 6;

function Marks({ name, profiles }: { name: string; profiles: ProfilesStore }) {
  const { marks, savedNames } = profiles;
  if (marks.deprecated.includes(name)) {
    return (
      <Button size="sm" variant="secondary" onClick={() => profiles.restore(name)}>
        Restore
      </Button>
    );
  }
  return (
    <>
      {marks.preferred === name ? (
        <Button size="sm" variant="secondary" onClick={profiles.unprefer}>
          Stop preferring
        </Button>
      ) : (
        <Button size="sm" variant="secondary" onClick={() => profiles.prefer(name)}>
          Prefer
        </Button>
      )}
      <Button size="sm" variant="ghost" disabled={!canDeprecate(savedNames, marks, name)} onClick={() => profiles.deprecate(name)}>
        Deprecate
      </Button>
    </>
  );
}

function ShownBelow({ name, profiles }: { name: string; profiles: ProfilesStore }) {
  return profiles.current.name === name ? (
    <Badge tone="quiet">Shown below</Badge>
  ) : (
    <Button size="sm" variant="secondary" onClick={() => profiles.setEditing(name)}>
      Show below
    </Button>
  );
}

function ProfileCard({ profile, profiles }: { profile: OrchestratorProfile; profiles: ProfilesStore }) {
  const facts = profileFacts(profile);
  const { name } = profile;
  const deprecated = profiles.marks.deprecated.includes(name);
  return (
    <li
      aria-label={name}
      className={cx(
        'flex min-w-0 flex-col gap-2 border rounded-panel p-panel-sm',
        profiles.current.name === name ? 'border-accent bg-accent-soft' : 'border-border bg-surface',
      )}>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className={cx('min-w-0 text-style-subheading [overflow-wrap:anywhere]', deprecated ? 'text-text-muted' : 'text-heading')}>
          {name}
        </span>
        {profiles.marks.preferred === name ? <Badge tone="done">Preferred</Badge> : null}
        {deprecated ? <Badge tone="quiet">Deprecated</Badge> : null}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-style-caption">
        <dt>Coordinator</dt>
        <dd className="text-text">{facts.coordinator}</dd>
        <dt>Steps</dt>
        <dd className="text-text">{facts.steps}</dd>
        <dt>Run limits</dt>
        <dd className="tabular-nums text-text">{facts.limits}</dd>
      </dl>
      <div className="mt-auto flex flex-wrap items-center gap-2">
        <ShownBelow name={name} profiles={profiles} />
        <Marks name={name} profiles={profiles} />
      </div>
    </li>
  );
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
    <section aria-label="Unsaved edits" className="space-y-2 border rounded-panel border-attention/35 bg-attention-soft p-panel-sm">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-style-subheading text-attention-text">Unsaved edits to {draft.base.name}</h3>
        <ShownBelow name={draft.profile.name} profiles={profiles} />
      </div>
      <p className="text-style-caption text-text">No run uses them until you save them as a profile.</p>
      <ul aria-label="Changes" className="list-disc space-y-0.5 pl-5 text-style-caption text-text [overflow-wrap:anywhere]">
        {changes.slice(0, SHOWN_CHANGES).map((change) => (
          <li key={change}>{change}</li>
        ))}
        {changes.length > SHOWN_CHANGES ? <li>and {changes.length - SHOWN_CHANGES} more</li> : null}
      </ul>
      <SaveForm profiles={profiles} label="Save the edits as a new profile" />
    </section>
  );
}

export function ProfilePanel() {
  const profiles = useProfilesStore();
  return (
    <Panel padding="md" className="space-y-3">
      <div className="space-y-1">
        <h2 className="text-style-heading">Orchestrator profiles</h2>
        <p className="text-style-caption">
          You pick a profile when you create a run. The preferred one is offered first. A deprecated one is not offered.
        </p>
      </div>
      <ul aria-label="Profiles" className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,22rem),1fr))]">
        {profiles.choices.map((profile) => (
          <ProfileCard key={profile.name} profile={profile} profiles={profiles} />
        ))}
      </ul>
      {profiles.draft ? (
        <UnsavedEdits draft={profiles.draft} profiles={profiles} />
      ) : (
        <details className="text-style-caption">
          <summary className="cursor-pointer hover:text-heading">Copy {profiles.current.name} under a new name</summary>
          <div className="mt-2">
            <SaveForm profiles={profiles} label="Name of the copy" />
          </div>
        </details>
      )}
    </Panel>
  );
}
