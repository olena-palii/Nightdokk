import { Button } from '@/ui';

export function FormFooter({
  error,
  submitLabel,
  disabled,
  sending,
  onCancel,
}: {
  error: string | null;
  submitLabel: string;
  disabled: boolean;
  sending: boolean;
  onCancel: () => void;
}) {
  return (
    <>
      {error === null ? null : (
        <p role="alert" className="text-style-body text-danger-text">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" disabled={sending} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" size="sm" disabled={disabled}>
          {submitLabel}
        </Button>
      </div>
    </>
  );
}
