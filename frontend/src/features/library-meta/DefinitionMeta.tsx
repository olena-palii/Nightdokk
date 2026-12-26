import { Pencil } from 'lucide-react';
import { useState } from 'react';
import { DefinitionLink } from '@/features/definition-link/DefinitionLink';
import { agents } from '@/features/definition-link/definitions';

import { AutoGrowTextArea, Badge, Button, CodeTag, DocumentSheet, DocumentText } from '@/ui';
import { scopeOptionFor, sortScopesInOrder } from './scopeData';
import { useLibraryStore } from '@/store/library';
import { TextComparison, type TextVersion } from '@/features/version-compare/TextComparison';

type AgentSkills = Readonly<Record<string, readonly string[]>>;

function relatedNames(name: string, agentSkills: AgentSkills): { heading: string; items: readonly string[] } {
  if (Object.hasOwn(agents, name)) {
    return { heading: 'Connected skills', items: agentSkills[name] ?? [] };
  }
  const users = Object.entries(agentSkills)
    .filter(([, list]) => list.includes(name))
    .map(([agent]) => agent);
  return { heading: 'Used by agents', items: users };
}

export function DefinitionConnections({ name }: { name: string }) {
  const { agentSkills } = useLibraryStore();
  const { heading, items } = relatedNames(name, agentSkills);
  return (
    <div className="flex flex-wrap items-center gap-2 text-style-caption">
      <span>{heading}:</span>
      {items.length === 0 ? (
        <span className="text-text-faint">None linked yet</span>
      ) : (
        items.map((item) => (
          <CodeTag key={item}>
            <DefinitionLink name={item} understated />
          </CodeTag>
        ))
      )}
    </div>
  );
}

export function ScopeList({ scopes }: { scopes: readonly string[] }) {
  const ordered = sortScopesInOrder(scopes);
  return (
    <div className="flex flex-wrap items-center gap-2 text-style-caption">
      <span>Used in:</span>
      {ordered.map((value) => (
        <Badge key={value} tone="quiet">
          {scopeOptionFor(value).label}
        </Badge>
      ))}
    </div>
  );
}

export function VersionDiff({ versions, shown }: { versions: readonly TextVersion[]; shown: TextVersion }) {
  const [open, setOpen] = useState(false);
  const others = versions.filter((entry) => entry.number !== shown.number);
  if (others.length === 0) return null;
  return (
    <div className="space-y-2">
      <Button size="sm" variant="secondary" aria-expanded={open} onClick={() => setOpen(!open)}>
        Compare with another version
      </Button>
      {open ? (
        <TextComparison
          versions={others}
          initial={shown.number > 1 ? shown.number - 1 : shown.number + 1}
          text={shown.text}
          shown={shown.number}
        />
      ) : null}
    </div>
  );
}

interface InstructionsEditorProps {
  fileName: string;
  versions: readonly TextVersion[];
  shown: TextVersion;
  onSaveCurrent: (value: string) => void;
  onSaveNew: (value: string) => void;
}

function EditPane({ fileName, versions, shown, onSaveCurrent, onSaveNew, onClose }: InstructionsEditorProps & { onClose: () => void }) {
  const [draft, setDraft] = useState(shown.text);
  const unchanged = !draft.trim() || draft.trim() === shown.text;
  const versionLabel = `v${String(shown.number)}`;
  return (
    <DocumentSheet fileName={fileName} note={`Editing ${versionLabel}`}>
      <div className="grid gap-4 p-panel lg:grid-cols-2">
        <div className="min-w-0 space-y-3">
          <AutoGrowTextArea
            rows={5}
            maxRows={30}
            className="font-mono text-style-code"
            aria-label="Instructions"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              disabled={unchanged}
              onClick={() => {
                onSaveNew(draft.trim());
                onClose();
              }}>
              Save as new main version
            </Button>
            <Button
              variant="secondary"
              disabled={unchanged}
              onClick={() => {
                onSaveCurrent(draft.trim());
                onClose();
              }}>
              Save to {versionLabel}
            </Button>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
          </div>
          <p className="text-style-caption">
            Next runs use a new main version. Saving to {versionLabel} rewrites the text its past runs used.
          </p>
        </div>
        <TextComparison versions={versions} initial={shown.number} text={draft.trim()} shown="edit" />
      </div>
    </DocumentSheet>
  );
}

export function InstructionsEditor(props: InstructionsEditorProps) {
  const [editing, setEditing] = useState(false);
  if (editing) return <EditPane {...props} onClose={() => setEditing(false)} />;
  return (
    <DocumentSheet
      fileName={props.fileName}
      actions={
        <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
          <Pencil size={14} aria-hidden />
          Edit instructions
        </Button>
      }>
      <DocumentText>{props.shown.text}</DocumentText>
    </DocumentSheet>
  );
}
