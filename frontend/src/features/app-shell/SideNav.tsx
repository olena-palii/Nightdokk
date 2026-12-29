import { PageIcon, type WorkspaceNavGroup } from '@/ui';

export function SideNav({ groups }: { groups: readonly WorkspaceNavGroup[] }) {
  const items = groups.flatMap((group) => group.items);
  const opened = items.find((item) => item.active);
  return (
    <nav className="side-nav" aria-label="Pages">
      {items
        .filter((item) => item.under === undefined)
        .map(({ id, page, label, count, active, onClick }) => (
          <button
            type="button"
            key={id}
            aria-label={label}
            title={label}
            data-page={page}
            aria-current={active || (page && opened?.under === page) ? 'page' : undefined}
            onClick={onClick}>
            {page && <PageIcon page={page} />}
            <span>{label}</span>
            {count ? <b>{count}</b> : null}
          </button>
        ))}
    </nav>
  );
}
