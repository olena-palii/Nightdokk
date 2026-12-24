import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { CheckScript } from '@/features/stage-config/stageData';
import { Button, InfoHint, Input, Switch } from '@/ui';

interface RowActions {
  onEdit: (script: CheckScript) => void;
  onRemove: (scriptId: string) => void;
}

function ScriptRow({
  script,
  index,
  onToggle,
  actions,
}: {
  script: CheckScript;
  index: number;
  onToggle: (enabled: boolean) => void;
  actions?: RowActions;
}) {
  return (
    <li className="flex items-start justify-between gap-3 py-2.5 text-style-caption">
      <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="w-4 shrink-0 tabular-nums text-text-faint">{index + 1}.</span>
        <span className="text-style-label text-heading">{script.name}</span>
        <code className="min-w-0 font-mono text-text-secondary [overflow-wrap:anywhere]">{script.command}</code>
      </div>
      {actions ? (
        <div className="flex shrink-0 items-center gap-1">
          <Button size="sm" variant="ghost" aria-label={`Edit ${script.name}`} title="Edit" onClick={() => actions.onEdit(script)}>
            <Pencil size={14} aria-hidden />
          </Button>
          <Button size="sm" variant="ghost" aria-label={`Remove ${script.name}`} title="Remove" onClick={() => actions.onRemove(script.id)}>
            <Trash2 size={14} aria-hidden />
          </Button>
        </div>
      ) : null}
      <Switch aria-label={`Enable ${script.name}`} checked={script.enabled} onCheckedChange={onToggle} />
    </li>
  );
}

export function CheckScriptRows({
  scripts,
  onToggle,
  actions,
}: {
  scripts: readonly CheckScript[];
  onToggle: (scriptId: string, enabled: boolean) => void;
  actions?: RowActions;
}) {
  return (
    <ol className="mt-2.5 divide-y divide-divider/60 border-t border-divider">
      {scripts.map((script, index) => (
        <ScriptRow key={script.id} script={script} index={index} onToggle={(enabled) => onToggle(script.id, enabled)} actions={actions} />
      ))}
    </ol>
  );
}

interface ScriptForm {
  id: string | null;
  name: string;
  command: string;
}

export function CheckScriptList({ scripts, onChange }: { scripts: readonly CheckScript[]; onChange: (next: CheckScript[]) => void }) {
  const [form, setForm] = useState<ScriptForm | null>(null);
  const ready = Boolean(form?.name.trim() && form.command.trim());
  const save = () => {
    if (!form) return;
    const fields = { name: form.name.trim(), command: form.command.trim() };
    onChange(
      form.id
        ? scripts.map((script) => (script.id === form.id ? { ...script, ...fields } : script))
        : [...scripts, { id: `script-${String(Date.now())}`, ...fields, enabled: true }],
    );
    setForm(null);
  };

  return (
    <div className="space-y-1 border-t border-divider pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-style-heading">Scripts</h2>
          <span className="text-style-caption tabular-nums">
            {scripts.filter((script) => script.enabled).length} / {scripts.length} enabled
          </span>
          <InfoHint label="About scripts">Code runs every script. No agent, model or effort is involved.</InfoHint>
        </div>
        {form ? null : (
          <Button size="sm" variant="secondary" onClick={() => setForm({ id: null, name: '', command: '' })}>
            <Plus size={14} aria-hidden />
            Add script
          </Button>
        )}
      </div>
      <CheckScriptRows
        scripts={scripts}
        onToggle={(id, enabled) => onChange(scripts.map((script) => (script.id === id ? { ...script, enabled } : script)))}
        actions={{
          onEdit: ({ id, name, command }) => setForm({ id, name, command }),
          onRemove: (id) => {
            onChange(scripts.filter((script) => script.id !== id));
            setForm((current) => (current?.id === id ? null : current));
          },
        }}
      />
      {form ? (
        <div className="flex flex-wrap items-center gap-2 border rounded-panel border-border bg-surface-muted p-panel-sm">
          <Input
            aria-label="Script name"
            placeholder="Script name..."
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
            className="min-w-44 flex-1"
          />
          <Input
            aria-label="Script command"
            placeholder="Command..."
            value={form.command}
            onChange={(event) => setForm({ ...form, command: event.target.value })}
            className="min-w-44 flex-1"
          />
          <Button size="sm" variant="primary" disabled={!ready} onClick={save}>
            {form.id ? 'Save' : 'Add'}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setForm(null)}>
            Cancel
          </Button>
        </div>
      ) : null}
    </div>
  );
}
