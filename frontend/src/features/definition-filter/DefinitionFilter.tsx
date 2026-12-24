import { useState } from 'react';
import { skills } from '@/features/definition-link/definitions';
import { Button, Input } from '@/ui';

const skillNames = Object.keys(skills);

interface DefinitionFilterProps {
  options: string[];
  selected: string[];
  onChange: (values: string[]) => void;
  together: boolean;
  onTogetherChange: (value: boolean) => void;
}

function FilterGroup({
  title,
  items,
  selected,
  onToggle,
}: {
  title: string;
  items: string[];
  selected: string[];
  onToggle: (option: string, checked: boolean) => void;
}) {
  return (
    <div className="border rounded-panel border-border p-2.5 space-y-1.5">
      <div className="px-1 text-style-overline">{title}</div>
      {items.length === 0 ? (
        <p className="px-1 py-1 text-style-caption text-text-faint">No matching {title.toLowerCase()}.</p>
      ) : (
        <div className="grid max-h-48 grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] overflow-y-auto">
          {items.map((option) => (
            <label
              key={option}
              className="flex min-w-0 cursor-pointer rounded-control items-center gap-2 px-2 py-1 text-style-caption wrap-anywhere hover:bg-hover">
              <input type="checkbox" checked={selected.includes(option)} onChange={(event) => onToggle(option, event.target.checked)} />
              {option}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

export function DefinitionFilter({ options, selected, onChange, together, onTogetherChange }: DefinitionFilterProps) {
  const [search, setSearch] = useState('');
  const visible = options.filter((option) => option.toLowerCase().includes(search.trim().toLowerCase()));
  const visibleSkills = visible.filter((option) => skillNames.includes(option));
  const visibleAgents = visible.filter((option) => !skillNames.includes(option));

  function updateSelection(values: string[]) {
    onChange(values);
    if (values.length < 2 && together) onTogetherChange(false);
  }

  function handleToggle(option: string, checked: boolean) {
    updateSelection(checked ? [...selected, option] : selected.filter((value) => value !== option));
  }

  return (
    <fieldset className="min-w-0 space-y-3">
      <legend className="mb-2 text-style-subheading">Filter definitions</legend>
      <div className="flex flex-wrap items-center gap-3">
        <Input
          aria-label="Search definitions"
          type="search"
          className="w-72 max-w-full"
          placeholder="Search agents and skills"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        {selected.length > 0 && (
          <>
            <span className="text-style-caption">{String(selected.length)} selected</span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                updateSelection([]);
                setSearch('');
              }}>
              Clear selection
            </Button>
          </>
        )}
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <FilterGroup title="Agents" items={visibleAgents} selected={selected} onToggle={handleToggle} />
        <FilterGroup title="Skills" items={visibleSkills} selected={selected} onToggle={handleToggle} />
      </div>

      {selected.length > 1 && (
        <label className="flex items-center gap-2 text-style-label">
          <input type="checkbox" checked={together} onChange={(event) => onTogetherChange(event.target.checked)} />
          Only runs using all selected
        </label>
      )}
    </fieldset>
  );
}
