import { PALETTE_TOKEN_GROUPS, TYPOGRAPHY_SPECIMENS } from '@/styles/theme';
import { crewMembers, CrewPortrait, Panel } from '@/ui';
import { Section } from '@/gallery/chrome';

const CONTRAST_PAIRS: readonly {
  label: string;
  bgClass: string;
  fgClass: string;
  sample: string;
}[] = [
  { label: 'heading on surface', bgClass: 'bg-surface', fgClass: 'text-heading', sample: 'Control Plane Heading' },
  { label: 'text on surface', bgClass: 'bg-surface', fgClass: 'text-text', sample: 'Primary body text' },
  {
    label: 'text-secondary on surface-muted',
    bgClass: 'bg-surface-muted',
    fgClass: 'text-text-secondary',
    sample: 'Sidebar & table label',
  },
  { label: 'text-muted on surface-elevated', bgClass: 'bg-surface-elevated', fgClass: 'text-text-muted', sample: 'Updated 4m ago' },
  { label: 'on-primary on primary', bgClass: 'bg-primary', fgClass: 'text-on-primary', sample: 'Primary Action' },
  { label: 'on-highlight on highlight', bgClass: 'bg-highlight', fgClass: 'text-on-highlight', sample: 'Selected Item & Active Nav' },
  { label: 'on-accent on accent', bgClass: 'bg-accent', fgClass: 'text-on-accent', sample: 'Accent Fill' },
  { label: 'attention-text on attention-soft', bgClass: 'bg-attention-soft', fgClass: 'text-attention-text', sample: 'Waiting for input' },
  { label: 'review-text on review-soft', bgClass: 'bg-review-soft', fgClass: 'text-review-text', sample: 'Ready for review' },
  { label: 'danger-text on danger-soft', bgClass: 'bg-danger-soft', fgClass: 'text-danger-text', sample: 'Checks failed' },
  { label: 'limit-text on limit-soft', bgClass: 'bg-limit-soft', fgClass: 'text-limit-text', sample: 'Quota paused' },
  { label: 'success-text on success-soft', bgClass: 'bg-success-soft', fgClass: 'text-success-text', sample: 'All checks passing' },
  { label: 'info-text on info-soft', bgClass: 'bg-info-soft', fgClass: 'text-info-text', sample: 'Informational notice' },
];

export function ColorsPage() {
  return (
    <div className="flex flex-col gap-6">
      <Section title="Crew">
        {crewMembers.map((member) => (
          <span className="flex items-center gap-2 text-style-label" key={member}>
            <CrewPortrait member={member} />
            {member}
          </span>
        ))}
      </Section>
      {PALETTE_TOKEN_GROUPS.map((group) => (
        <Section key={group.group} title={group.group} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {group.tokens.map((token) => (
            <Panel key={token.name} padding="sm" className="flex items-center gap-3">
              <div
                aria-hidden="true"
                className="h-10 w-10 shrink-0 border rounded-panel border-border-strong"
                style={{ backgroundColor: `var(${token.cssVar})` }}
              />
              <div className="min-w-0">
                <div className="text-style-label truncate">{token.name}</div>
                <div className="text-style-code truncate text-text-muted">{token.cssVar}</div>
                <div className="text-style-caption truncate">{token.description}</div>
              </div>
            </Panel>
          ))}
        </Section>
      ))}

      <Section title="Foreground / Background Pairs" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {CONTRAST_PAIRS.map((pair) => (
          <div key={pair.label} className={`flex flex-col gap-1 border rounded-panel border-border px-3.5 py-2.5 ${pair.bgClass}`}>
            <span className={`text-style-subheading ${pair.fgClass}`}>{pair.sample}</span>
            <span className={`text-style-code ${pair.fgClass}`}>{pair.label}</span>
          </div>
        ))}
      </Section>
    </div>
  );
}

export function TypographyPage() {
  return (
    <Section title="Text styles" className="flex-col items-stretch">
      <Panel className="divide-y divide-divider">
        {TYPOGRAPHY_SPECIMENS.map((specimen) => (
          <div key={specimen.name} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:gap-6">
            <div className="w-40 shrink-0">
              <div className="text-style-label">{specimen.name}</div>
              <div className="text-style-code text-text-muted">.{specimen.className}</div>
            </div>
            <p className={specimen.className}>{specimen.sample}</p>
          </div>
        ))}
      </Panel>
    </Section>
  );
}
