export function LatestNote({ shown, total }: { shown: number; total: number }) {
  if (shown === total) return null;
  return ` Latest ${String(shown)} of ${total.toLocaleString('en-US')}.`;
}
