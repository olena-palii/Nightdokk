import {
  Blocks,
  BookOpen,
  Bot,
  BriefcaseBusiness,
  Bug,
  ChartColumn,
  CodeXml,
  Eye,
  EyeOff,
  FilePen,
  Files,
  FlaskConical,
  Folder,
  History,
  House,
  ListChecks,
  Map as MapIcon,
  Moon,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  SquareKanban,
  SquareTerminal,
  Sun,
  User,
  Workflow,
} from 'lucide-react';

const ICONS = {
  notes: BookOpen,
  managers: BriefcaseBusiness,
  docs: Files,
  history: History,
  designs: FilePen,
  home: House,
  agents: Bot,
  sessions: SquareTerminal,
  stages: Workflow,
  library: Blocks,
  boards: SquareKanban,
  projects: Folder,
  statistics: ChartColumn,
  issues: Bug,
  prevention: ShieldCheck,
  experiments: FlaskConical,
  settings: Settings,
  sun: Sun,
  moon: Moon,
  map: MapIcon,
  work: CodeXml,
  checks: ListChecks,
  agent_review: Eye,
  review: User,
  'project-setup': SlidersHorizontal,
  'blind-tests': EyeOff,
} as const;

export type GlyphName = keyof typeof ICONS;

export function isGlyphName(name: string): name is GlyphName {
  return name in ICONS;
}

export function Glyph({ name, size, page }: { name: GlyphName; size: number; page?: string }) {
  const Icon = ICONS[name];
  return <Icon size={size} className={page ? 'page-icon' : 'glyph'} data-page={page} aria-hidden="true" />;
}
