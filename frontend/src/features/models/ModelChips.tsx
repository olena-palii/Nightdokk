import { Plus, X } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { movedItem } from '@/domain/models';
import { runModelIds, runModels, type RunModelId } from '@/domain/types';
import { useModelOptions } from '@/features/model-options/useModelOptions';
import { Button, Panel, Popover } from '@/ui';
import { SlimButton } from './SlimButton';
import { useDropSort } from './useDropSort';

function AddModel({ label, taken, onAdd }: { label: string; taken: readonly RunModelId[]; onAdd: (model: RunModelId) => void }) {
  const options = useModelOptions().filter(({ value }) => !taken.includes(value));
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  if (taken.length === runModelIds.length) return null;
  return (
    <>
      <Button ref={trigger} size="sm" aria-label={label} title={label} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Plus size={14} aria-hidden />
      </Button>
      <Popover open={open} anchor={trigger} onClose={() => setOpen(false)} align="start" role="group" aria-label={label}>
        <div className="flex min-w-48 flex-col p-1">
          {options.map(({ value, label: name, tag, icon }) => (
            <Button
              key={value}
              size="sm"
              variant="ghost"
              className="justify-start! gap-2"
              onClick={() => {
                setOpen(false);
                onAdd(value);
              }}>
              {icon}
              <span className="flex-1 text-left">{name}</span>
              <span className="text-style-caption text-text-faint">{tag}</span>
            </Button>
          ))}
        </div>
      </Popover>
    </>
  );
}

interface ModelChipsProps {
  name: string;
  models: readonly RunModelId[];
  keepOne?: boolean;
  onChange: (next: RunModelId[]) => void;
}

export function ModelChips({ name, models, keepOne = false, onChange }: ModelChipsProps) {
  const options = useModelOptions();
  const sort = useDropSort(useId(), (from, to) => onChange(movedItem(models, from, to)));
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-2">
      <ol aria-label={`Models of ${name}`} className="contents">
        {models.map((model, index) => {
          const title = runModels[model].name;
          return (
            <Panel
              as="li"
              key={model}
              {...sort.item(index)}
              className="inline-flex items-center gap-0.5 py-0.5 pr-0.5 pl-1.5 pointer-coarse:gap-2 pointer-coarse:pl-0.5 data-over:bg-highlight">
              <button
                type="button"
                aria-label={`Move ${title} in ${name}`}
                className="touch-target inline-flex min-h-7 cursor-grab touch-none items-center gap-1 text-style-caption text-heading focus-visible:focus-outline"
                {...sort.handle(index)}>
                {options.find((option) => option.value === model)?.icon}
                {title}
              </button>
              {keepOne && models.length === 1 ? (
                <span className="w-1" />
              ) : (
                <SlimButton aria-label={`Remove ${title} from ${name}`} onClick={() => onChange(models.filter((item) => item !== model))}>
                  <X size={14} aria-hidden />
                </SlimButton>
              )}
            </Panel>
          );
        })}
      </ol>
      <AddModel label={`Add a model to ${name}`} taken={models} onAdd={(model) => onChange([...models, model])} />
    </div>
  );
}
