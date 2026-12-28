import { useMemo, useRef, useState, type ReactNode } from 'react';
import { DesignPicker } from '@/features/appearance/DesignPicker';
import { VersionStatus } from '@/features/updates/VersionStatus';
import { Glyph, PageIcon, useOutsidePress, useOverlay, type WorkspaceNavGroup } from '@/ui';

export function Compass({
  groups,
  footer,
  project,
}: {
  groups: readonly WorkspaceNavGroup[];
  footer?: ReactNode;
  project?: { icon: ReactNode; name: string };
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const inside = useMemo(() => [root], []);
  function close() {
    setOpen(false);
    trigger.current?.focus();
  }
  useOverlay(open, close);
  useOutsidePress(open, inside, () => setOpen(false));
  return (
    <div
      ref={root}
      className="compass"
      data-popover-root
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}>
      <button
        type="button"
        ref={trigger}
        className="mast-button"
        aria-label="Workspace map"
        title="Workspace map"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen(!open)}>
        <Glyph name="map" size={18} />
        <span>Map</span>
      </button>
      {open && (
        <nav aria-label="Main" className="port-map">
          <header>
            {project?.icon}
            <strong>{project?.name ?? 'Workspace map'}</strong>
          </header>
          <div className="port-families">
            {groups.map((group) => (
              <section key={group.title} aria-label={group.title}>
                {group.items.length > 1 ? <h2>{group.title}</h2> : null}
                <div>
                  {group.items.map(({ id, active, label, count, icon: Icon, page, onClick }) => (
                    <button
                      type="button"
                      key={id}
                      aria-label={label}
                      data-page={page}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => {
                        close();
                        onClick();
                      }}>
                      {page ? <PageIcon page={page} /> : Icon && <Icon size={17} aria-hidden />}
                      {label}
                      {!!count && <b>{count}</b>}
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
          <footer>
            {footer}
            <div className="flex w-full items-center gap-2">
              <VersionStatus onOpen={close} />
              <div className="map-theme">
                <span aria-hidden>Theme</span>
                <DesignPicker />
              </div>
            </div>
          </footer>
        </nav>
      )}
    </div>
  );
}
