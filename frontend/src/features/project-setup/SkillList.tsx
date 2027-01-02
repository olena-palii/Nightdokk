import { Plus, X } from 'lucide-react';
import { skills } from '@/features/definition-texts/definitions';
import { DefinitionLink } from '@/features/definition-link/DefinitionLink';
import { SlimButton } from '@/features/models/SlimButton';
import { ActionMenu, Panel } from '@/ui';

const SKILL_NAMES = Object.keys(skills).sort();

interface SkillListProps {
  owner: string;
  chosen: readonly string[];
  onChange: (chosen: readonly string[]) => void;
}

export function SkillList({ owner, chosen, onChange }: SkillListProps) {
  const free = SKILL_NAMES.filter((name) => !chosen.includes(name));
  return (
    <div className="flex flex-wrap items-center gap-2 text-style-body">
      <span className="text-text-muted">Skills:</span>
      <ul aria-label={`Skills of ${owner}`} className="contents">
        {chosen.map((name) => (
          <Panel as="li" key={name} padding="none" className="inline-flex min-w-0 items-center gap-2 py-1 pr-1 pl-2.5">
            <DefinitionLink name={name} label={name} />
            <SlimButton aria-label={`Remove ${name} from ${owner}`} onClick={() => onChange(chosen.filter((item) => item !== name))}>
              <X size={14} aria-hidden />
            </SlimButton>
          </Panel>
        ))}
      </ul>
      {free.length ? (
        <ActionMenu
          label={`Add a skill to ${owner}`}
          trigger={Plus}
          items={free.map((name) => ({ id: name, label: name, onSelect: () => onChange([...chosen, name]) }))}
        />
      ) : null}
    </div>
  );
}
