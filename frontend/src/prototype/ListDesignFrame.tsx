import { useMemo, useState, type ReactNode } from 'react';
import { ListDesignContext, type ListDesign, type ListField } from '@/features/list-designs/listDesign';
import { Chip } from '@/ui';

const FIELD_LABELS: Record<ListField, string> = { repository: 'Repository', tags: 'Tags', issueRun: 'Run' };
const FIELDS: readonly ListField[] = ['repository', 'tags', 'issueRun'];
const STORAGE_KEY = 'nightdokk.prototype.list-design.issues';

function storedFields(): readonly ListField[] | null {
  const stored = localStorage.getItem(STORAGE_KEY) ?? 'now';
  return stored === 'now' ? null : FIELDS.filter((field) => stored.split(',').includes(field));
}

export function ListDesignFrame({ children }: { children: ReactNode }) {
  const [fields, setFields] = useState(storedFields);
  const design = useMemo<ListDesign | null>(() => fields && { fields: new Set(fields) }, [fields]);
  const choose = (next: readonly ListField[] | null) => {
    setFields(next);
    localStorage.setItem(STORAGE_KEY, next ? next.join(',') : 'now');
  };
  return (
    <ListDesignContext value={design}>
      <div className="flex h-full min-h-0 flex-col gap-3">
        <div data-design-bar className="flex shrink-0 flex-col gap-2">
          <div role="group" aria-label="Design of this page" className="flex flex-wrap items-center gap-2">
            <span className="text-style-label">Design</span>
            <Chip selected={!fields} onClick={() => choose(null)}>
              Now
            </Chip>
            <Chip selected={fields?.length === FIELDS.length} onClick={() => choose(FIELDS)}>
              New
            </Chip>
          </div>
          {fields && (
            <div role="group" aria-label="Shown in the list" className="flex flex-wrap items-center gap-2">
              <span className="text-style-label">Show</span>
              {FIELDS.map((field) => {
                const shown = fields.includes(field);
                return (
                  <Chip
                    key={field}
                    selected={shown}
                    onClick={() => choose(shown ? fields.filter((other) => other !== field) : [...fields, field])}>
                    {FIELD_LABELS[field]}
                  </Chip>
                );
              })}
            </div>
          )}
        </div>
        <div className="min-h-0 flex-1">{children}</div>
      </div>
    </ListDesignContext>
  );
}
