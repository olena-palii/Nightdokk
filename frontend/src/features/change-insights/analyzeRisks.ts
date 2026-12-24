import type { FileChange } from '@/domain/types';

export interface RiskFlag {
  id: string;
  label: string;
  tone: 'attention' | 'danger';
  files: string[];
}

export interface ChangeRiskSummary {
  areas: string[];
  flags: RiskFlag[];
}

function named(words: string): RegExp {
  // eslint-disable-next-line security/detect-non-literal-regexp -- `words` is always a literal from RISK_RULES below
  return new RegExp(`(^|/)(${words})([/._-]|$)`, 'i');
}

const RISK_RULES: readonly { id: string; label: string; tone: 'attention' | 'danger'; pattern: RegExp }[] = [
  { id: 'migrations', label: 'DB migrations', tone: 'danger', pattern: /(^|\/)migrations?\//i },
  {
    id: 'security',
    label: 'Auth / security',
    tone: 'danger',
    pattern: named('auth|authentication|authorization|security|secrets?|token|permissions?'),
  },
  { id: 'api', label: 'API contract', tone: 'attention', pattern: named('api|routes?|schemas?|openapi') },
  { id: 'core', label: 'Core domain / state', tone: 'attention', pattern: named('core|domain|state_machine|store') },
  { id: 'config', label: 'Config / CI', tone: 'attention', pattern: /(\.ya?ml$|\.toml$|package\.json$|dockerfile|ci\/)/i },
];

function areaOf(path: string): string {
  const parts = path.split('/').filter(Boolean);
  if (parts.length <= 1) return 'root';
  if (parts[0] === 'frontend' || parts[0] === 'backend') {
    return parts.slice(0, 3).join('/');
  }
  return parts.slice(0, 2).join('/');
}

export function analyzeChangeRisks(files: readonly FileChange[]): ChangeRiskSummary {
  const areas = [...new Set(files.map((file) => areaOf(file.path)))].sort();
  const flags: RiskFlag[] = [];
  for (const rule of RISK_RULES) {
    const matched = files.filter((file) => rule.pattern.test(file.path)).map((file) => file.path);
    if (matched.length > 0) {
      flags.push({ id: rule.id, label: rule.label, tone: rule.tone, files: matched });
    }
  }
  return { areas, flags };
}

export function buildAutoChangeDiagram(files: readonly FileChange[]): string | null {
  if (files.length < 3) return null;
  const byArea = new Map<string, FileChange[]>();
  for (const file of files) {
    const area = areaOf(file.path);
    const list = byArea.get(area) ?? [];
    list.push(file);
    byArea.set(area, list);
  }
  if (byArea.size < 2) return null;
  const lines = ['flowchart LR', '  change["This change"]'];
  let idx = 0;
  for (const [area, list] of byArea) {
    idx += 1;
    const added = list.reduce((sum, item) => sum + item.added, 0);
    const removed = list.reduce((sum, item) => sum + item.removed, 0);
    const label = `${area} (${String(list.length)}f, +${String(added)}/-${String(removed)})`.replace(/"/g, "'");
    lines.push(`  a${String(idx)}["${label}"]`);
    lines.push(`  change --> a${String(idx)}`);
  }
  return lines.join('\n');
}
