import { useMemo } from 'react';
import { encode } from 'uqr';
import { cx } from './cx';

const QUIET_ZONE = 4;

export interface QrCodeProps {
  text: string;
  label: string;
  className?: string;
}

export function QrCode({ text, label, className }: QrCodeProps) {
  const { size, dark } = useMemo(() => {
    const code = encode(text, { ecc: 'M', border: QUIET_ZONE });
    const cells = code.data.flatMap((row, y) => row.map((filled, x) => (filled ? `M${String(x)} ${String(y)}h1v1h-1z` : '')));
    return { size: code.size, dark: cells.join('') };
  }, [text]);
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${String(size)} ${String(size)}`}
      shapeRendering="crispEdges"
      className={cx('block aspect-square', className)}>
      <path fill="var(--token-code-paper)" d={`M0 0h${String(size)}v${String(size)}h-${String(size)}z`} />
      <path fill="var(--token-code-ink)" d={dark} />
    </svg>
  );
}
