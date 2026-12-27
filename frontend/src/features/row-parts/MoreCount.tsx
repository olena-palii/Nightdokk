export function MoreCount({ names }: { names: readonly string[] }) {
  if (names.length === 0) return null;
  return (
    <span title={names.join(', ')} className="shrink-0 text-style-caption">
      +{names.length}
    </span>
  );
}
