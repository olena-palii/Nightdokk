import { useId, type ComponentProps } from 'react';
import { Input } from '@/ui';

interface ManagerNameFieldProps extends Pick<ComponentProps<typeof Input>, 'placeholder'> {
  value: string;
  problem: string | null;
  onChange: (name: string) => void;
}

export function ManagerNameField({ value, problem, onChange, placeholder }: ManagerNameFieldProps) {
  const problemId = useId();
  return (
    <div className="space-y-1">
      <label className="block space-y-1 text-style-label">
        <span>Name</span>
        <Input
          className="w-full"
          placeholder={placeholder}
          value={value}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? problemId : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      {problem ? (
        <p id={problemId} className="text-style-caption text-danger-text">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
