export function PullRequestChip({ number, href, label }: { number: number; href: string; label?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      title={label}
      className="inline-flex items-center gap-1 border rounded-control border-border bg-surface-subtle px-2 py-0.5 text-style-caption font-medium whitespace-nowrap text-text-muted transition-colors hover:border-highlight-border hover:text-text">
      PR #{number}
    </a>
  );
}
