import { Check, Copy, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/ui';

const RESULT_ICONS = { Copied: Check, 'Copy failed': X } as const;

const TEXT_LOOK = { variant: 'ghost', iconSize: 14, className: undefined } as const;
const ICON_LOOKS = {
  inline: { variant: 'ghost', iconSize: 14, className: 'size-6 !p-0 align-middle' },
  field: { variant: 'secondary', iconSize: 18, className: 'w-9 shrink-0 self-stretch !p-0' },
} as const;

export function CopyButton({
  label,
  getText,
  disabled,
  iconOnly,
}: {
  label: string;
  getText: () => string;
  disabled?: boolean;
  iconOnly?: keyof typeof ICON_LOOKS;
}) {
  const [result, setResult] = useState<keyof typeof RESULT_ICONS | null>(null);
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

  const { variant, iconSize, className } = iconOnly ? ICON_LOOKS[iconOnly] : TEXT_LOOK;
  const Icon = result ? RESULT_ICONS[result] : Copy;

  return (
    <Button
      size="sm"
      variant={variant}
      title={result ?? label}
      aria-label={result ?? label}
      aria-live="polite"
      disabled={disabled}
      className={className}
      onClick={() => void copy()}>
      <Icon size={iconSize} />
      {iconOnly ? null : (result ?? 'Copy')}
    </Button>
  );
}
