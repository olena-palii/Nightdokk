export const designSections = ['Goal', 'Design', 'Guarantees', 'Out of scope', 'Accepted limits', 'Acceptance criteria'] as const;
export type DesignSection = (typeof designSections)[number];

export interface DesignVersion {
  text: string;
  author: string;
  reason: string;
  at: string;
  small?: true;
}

export interface NumberedVersion extends DesignVersion {
  number: number;
}

export interface DesignApproval {
  version: number;
  at: string;
}

export interface DesignText {
  versions: readonly DesignVersion[];
  approvals: readonly DesignApproval[];
}

export interface TextSection {
  title: string | null;
  body: string;
}

export function currentVersion({ versions }: Pick<DesignText, 'versions'>): number {
  return versions.length;
}

export function textOf(design: Pick<DesignText, 'versions'>, version = currentVersion(design)): string {
  return design.versions[version - 1]?.text ?? '';
}

export function sectionsOf(text: string): TextSection[] {
  const [intro = '', ...parts] = text.split(/^## /m);
  const sections = parts.map((part): TextSection => {
    const [title = '', ...lines] = part.split('\n');
    return { title: title.trim(), body: lines.join('\n').trim() };
  });
  return intro.trim() === '' ? sections : [{ title: null, body: intro.trim() }, ...sections];
}

export function sectionBody(text: string, section: DesignSection): string {
  return sectionsOf(text).find(({ title }) => title === section)?.body ?? '';
}

export function criteriaOf(text: string): string[] {
  return sectionBody(text, 'Acceptance criteria')
    .split('\n')
    .flatMap((line) => (line.startsWith('- ') ? [line.slice(2).trim()] : []));
}

export function lastApproval({ approvals }: Pick<DesignText, 'approvals'>): DesignApproval | null {
  return approvals.at(-1) ?? null;
}

export function numberedVersions({ versions }: Pick<DesignText, 'versions'>): NumberedVersion[] {
  return versions.map((version, index) => ({ ...version, number: index + 1 }));
}

export function changesSinceApproval(design: DesignText): NumberedVersion[] {
  const approval = lastApproval(design);
  if (!approval || textOf(design, approval.version) === textOf(design)) return [];
  return numberedVersions(design).slice(approval.version);
}

export function changesToApprove(design: DesignText): NumberedVersion[] {
  return changesSinceApproval(design).filter(({ small }) => !small);
}

export function approveText<T extends DesignText>(design: T, version: number, at: string): T {
  const approved = lastApproval(design)?.version ?? 0;
  if (version <= approved || version > currentVersion(design)) return design;
  return { ...design, approvals: [...design.approvals, { version, at }] };
}
