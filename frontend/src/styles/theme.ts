export type ThemePaletteId = 'default' | 'paper' | 'ivory' | 'linen' | 'mist' | 'sage' | 'stone' | 'heather' | 'lagoon' | 'iris' | 'guava';
export const PROJECT_COLORS: Record<ThemePaletteId, { label: string; color: string }> = {
  default: { label: 'Sky', color: 'var(--token-project-sky)' },
  paper: { label: 'Copper', color: 'var(--token-project-copper)' },
  ivory: { label: 'Peach', color: 'var(--token-project-peach)' },
  linen: { label: 'Honey', color: 'var(--token-project-honey)' },
  mist: { label: 'Mint', color: 'var(--token-project-mint)' },
  sage: { label: 'Leaf', color: 'var(--token-project-leaf)' },
  stone: { label: 'Silver', color: 'var(--token-project-silver)' },
  heather: { label: 'Orchid', color: 'var(--token-project-orchid)' },
  lagoon: { label: 'Lagoon', color: 'var(--token-project-lagoon)' },
  iris: { label: 'Iris', color: 'var(--token-project-iris)' },
  guava: { label: 'Rose', color: 'var(--token-project-rose)' },
};
export function projectColor(id: ThemePaletteId | null | undefined) {
  return PROJECT_COLORS[id ?? 'default'].color;
}
export function inkOf(color: string) {
  return `color-mix(in oklab, ${color} 45%, var(--color-heading))`;
}
export interface PaletteTokenGroup {
  group: string;
  tokens: { name: string; cssVar: string; description: string }[];
}

/** @galleryOnly */
export const PALETTE_TOKEN_GROUPS: PaletteTokenGroup[] = [
  {
    group: 'Surfaces & Borders',
    tokens: [
      { name: 'surface', cssVar: '--color-surface', description: 'Main app canvas' },
      { name: 'surface-muted', cssVar: '--color-surface-muted', description: 'Sidebar, header & table header background' },
      { name: 'surface-subtle', cssVar: '--color-surface-subtle', description: 'Hover & subtle wells' },
      { name: 'surface-elevated', cssVar: '--color-surface-elevated', description: 'Cards, panels & dialogs' },
      { name: 'border', cssVar: '--color-border', description: 'Default hairline border' },
      { name: 'border-strong', cssVar: '--color-border-strong', description: 'Interactive control border' },
      { name: 'overlay', cssVar: '--color-overlay', description: 'Modal backdrop scrim' },
      { name: 'divider', cssVar: '--color-divider', description: 'Lines between rows & sections' },
      { name: 'table-head', cssVar: '--color-table-head', description: 'Table header background' },
      { name: 'tab-current', cssVar: '--color-tab-current', description: 'Selected tab background' },
      { name: 'tab-current-text', cssVar: '--color-tab-current-text', description: 'Selected tab text' },
    ],
  },
  {
    group: 'Typography',
    tokens: [
      { name: 'heading', cssVar: '--color-heading', description: 'Page & section headings' },
      { name: 'text', cssVar: '--color-text', description: 'Primary body copy' },
      { name: 'text-secondary', cssVar: '--color-text-secondary', description: 'Labels & sub-headings' },
      { name: 'text-muted', cssVar: '--color-text-muted', description: 'Metadata & captions' },
      { name: 'text-faint', cssVar: '--color-text-faint', description: 'Subtle hints' },
      { name: 'disabled', cssVar: '--color-disabled', description: 'Disabled controls' },
    ],
  },
  {
    group: 'Primary, Highlight & Accent',
    tokens: [
      { name: 'primary', cssVar: '--color-primary', description: 'Primary action fill' },
      { name: 'primary-hover', cssVar: '--color-primary-hover', description: 'Primary action hover' },
      { name: 'primary-press', cssVar: '--color-primary-press', description: 'Primary action pressed' },
      { name: 'hover', cssVar: '--color-hover', description: 'Hovered rows, buttons & options' },
      { name: 'on-primary', cssVar: '--color-on-primary', description: 'Text & icons on primary fill' },
      { name: 'danger-action', cssVar: '--color-danger-action', description: 'Text & edge of a button that removes something' },
      { name: 'highlight', cssVar: '--color-highlight', description: 'Selected nav, rows, chips & list items' },
      { name: 'on-highlight', cssVar: '--color-on-highlight', description: 'Text on highlighted/selected surface' },
      { name: 'highlight-border', cssVar: '--color-highlight-border', description: 'Selected chip, tab & picker border' },
      { name: 'accent', cssVar: '--color-accent', description: 'Accent fills & progress indicators' },
      { name: 'accent-soft', cssVar: '--color-accent-soft', description: 'Soft accent badge surface' },
      { name: 'on-accent', cssVar: '--color-on-accent', description: 'Text & icons on accent fill' },
      { name: 'accent-text', cssVar: '--color-accent-text', description: 'Links & accent text' },
      { name: 'focus', cssVar: '--color-focus', description: 'Keyboard focus ring' },
    ],
  },
  {
    group: 'Semantic Status',
    tokens: [
      { name: 'attention', cssVar: '--color-attention', description: 'Waiting for user input' },
      { name: 'attention-soft', cssVar: '--color-attention-soft', description: 'Attention badge surface' },
      { name: 'attention-text', cssVar: '--color-attention-text', description: 'Attention text on soft surface' },
      { name: 'review', cssVar: '--color-review', description: 'PR / work ready for review' },
      { name: 'review-soft', cssVar: '--color-review-soft', description: 'Review badge surface' },
      { name: 'review-text', cssVar: '--color-review-text', description: 'Review text on soft surface' },
      { name: 'danger', cssVar: '--color-danger', description: 'Failed / destructive action' },
      { name: 'danger-soft', cssVar: '--color-danger-soft', description: 'Danger badge surface' },
      { name: 'danger-text', cssVar: '--color-danger-text', description: 'Danger text on soft surface' },
      { name: 'limit', cssVar: '--color-limit', description: 'Paused by provider quota' },
      { name: 'limit-soft', cssVar: '--color-limit-soft', description: 'Limit badge surface' },
      { name: 'limit-text', cssVar: '--color-limit-text', description: 'Limit text on soft surface' },
      { name: 'success', cssVar: '--color-success', description: 'Completed / passing' },
      { name: 'success-soft', cssVar: '--color-success-soft', description: 'Success badge surface' },
      { name: 'success-text', cssVar: '--color-success-text', description: 'Success text on soft surface' },
      { name: 'idea', cssVar: '--color-idea', description: 'Outline of the idea bulb' },
      { name: 'info', cssVar: '--color-info', description: 'Informational state' },
      { name: 'info-soft', cssVar: '--color-info-soft', description: 'Info badge surface' },
      { name: 'info-text', cssVar: '--color-info-text', description: 'Info text on soft surface' },
    ],
  },
  {
    group: 'Bar Fills',
    tokens: [
      { name: 'work', cssVar: '--color-work', description: 'Work bar edge, toggles & checkboxes' },
      { name: 'on-fill', cssVar: '--color-on-fill', description: 'Numbers on a bar' },
      { name: 'fill-work', cssVar: '--color-fill-work', description: 'Work & neutral measures' },
      { name: 'fill-success', cssVar: '--color-fill-success', description: 'Finished or better' },
      { name: 'fill-attention', cssVar: '--color-fill-attention', description: 'Sent back or needs you' },
      { name: 'fill-danger', cssVar: '--color-fill-danger', description: 'Failed or worse' },
      { name: 'fill-review', cssVar: '--color-fill-review', description: 'Review' },
      { name: 'fill-idea', cssVar: '--color-fill-idea', description: 'Light of the idea bulb' },
      { name: 'fill-info', cssVar: '--color-fill-info', description: 'Running' },
      { name: 'fill-neutral', cssVar: '--color-fill-neutral', description: 'Undecided or waiting' },
    ],
  },
  {
    group: 'Charts',
    tokens: [
      { name: 'viz-1', cssVar: '--color-viz-1', description: 'Chart series 1' },
      { name: 'viz-2', cssVar: '--color-viz-2', description: 'Chart series 2' },
      { name: 'viz-3', cssVar: '--color-viz-3', description: 'Chart series 3' },
      { name: 'viz-4', cssVar: '--color-viz-4', description: 'Chart series 4' },
      { name: 'viz-5', cssVar: '--color-viz-5', description: 'Chart series 5' },
      { name: 'viz-6', cssVar: '--color-viz-6', description: 'Chart series 6' },
      { name: 'viz-7', cssVar: '--color-viz-7', description: 'Chart series 7' },
      { name: 'viz-8', cssVar: '--color-viz-8', description: 'Chart series 8' },
    ],
  },
];

export interface TypographySpecimen {
  name: string;
  className: string;
  sample: string;
}

/** @galleryOnly */
export const TYPOGRAPHY_SPECIMENS: TypographySpecimen[] = [
  { name: 'Title', className: 'text-style-title', sample: 'Nightdokk Control Plane' },
  { name: 'Heading', className: 'text-style-heading', sample: 'Active Orchestrators' },
  { name: 'Subheading', className: 'text-style-subheading', sample: 'Waiting for your reply' },
  { name: 'Body', className: 'text-style-body', sample: 'Each session runs in an isolated Podman container with its own git worktree.' },
  { name: 'Label', className: 'text-style-label', sample: 'Provider quota (5h / 7d)' },
  { name: 'Caption', className: 'text-style-caption', sample: 'Updated 4 minutes ago · branch feat/auth-refresh' },
  { name: 'Overline', className: 'text-style-overline', sample: 'Attention · Work · System' },
  { name: 'Code', className: 'text-style-code', sample: 'git clone --local /repo /worktrees/run-42' },
];
