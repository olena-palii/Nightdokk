import { Check, Copy, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/ui';

export function CopyButton({
  label,
  getText,
  disabled,
  iconOnly,
}: {
  label: string;
  getText: () => string;
  disabled?: boolean;
  iconOnly?: boolean;
}) {
  const [result, setResult] = useState<'Copied' | 'Copy failed' | null>(null);
  useEffect(() => {
    if (!result) return;
    const timeout = window.setTimeout(() => setResult(null), 2000);
    return () => window.clearTimeout(timeout);
  }, [result]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(getText());
      setResult('Copied');
    } catch {
      setResult('Copy failed');
    }
  }

  return (
    <Button
      size="sm"
      variant="ghost"
      title={result ?? label}
      aria-label={result ?? label}
      aria-live="polite"
      disabled={disabled}
      className={iconOnly ? 'size-6 !p-0 align-middle' : undefined}
      onClick={() => void copy()}>
      {result === 'Copied' ? <Check size={14} /> : result === 'Copy failed' ? <X size={14} /> : <Copy size={14} />}
      {iconOnly ? null : (result ?? 'Copy')}
    </Button>
  );
}
