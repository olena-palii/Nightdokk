import { PageIcon, type WorkspaceNavGroup } from '@/ui';

export function SideNav({ groups }: { groups: readonly WorkspaceNavGroup[] }) {
  return (
    <nav className="side-nav" aria-label="Pages">
      {groups
        .flatMap((group) => group.items)
        .map(({ id, page, label, count, active, onClick }) => (
          <button
            type="button"
            key={id}
            aria-label={label}
            title={label}
            data-page={page}
            aria-current={active ? 'page' : undefined}
            onClick={onClick}>
            {page && <PageIcon page={page} />}
            <span>{label}</span>
            {count ? <b>{count}</b> : null}
          </button>
        ))}
    </nav>
  );
}
