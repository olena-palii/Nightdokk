export const designSections = [
  'Goal',
  'Why',
  'Words',
  'Design',
  'Risks',
  'Limitations',
  'Guarantees',
  'Out of scope',
  'Accepted limits',
  'Done when',
] as const;
export type DesignSection = (typeof designSections)[number];

export interface DesignPicture {
  title: string;
  columns: readonly string[];
  before: readonly (readonly string[])[];
  after: readonly (readonly string[])[];
}

export type DesignPictures = Readonly<Record<string, DesignPicture>>;

export interface DesignVersion {
  text: string;
  author: string;
  reason: string;
  at: string;
  small?: true;
  pictures?: DesignPictures;
}

export interface NumberedVersion extends DesignVersion {
  number: number;
}

export interface DesignApproval {
  version: number;
  at: string;
  by?: string;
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

function mergeSame(sections: readonly TextSection[]): TextSection[] {
  return sections.reduce<TextSection[]>((all, part) => {
    const same = all.find(({ title }) => title === part.title);
    if (!same) return [...all, part];
    return all.map((item) => (item === same ? { ...item, body: `${item.body}\n\n${part.body}`.trim() } : item));
  }, []);
}

export function sectionsOf(text: string): TextSection[] {
  const [intro = '', ...parts] = text.split(/^## /m);
  const sections = mergeSame(
    parts.map((part): TextSection => {
      const [title = '', ...lines] = part.split('\n');
      return { title: title.trim(), body: lines.join('\n').trim() };
    }),
  );
  return intro.trim() === '' ? sections : [{ title: null, body: intro.trim() }, ...sections];
}

export function sectionBody(text: string, section: DesignSection): string {
  return sectionsOf(text).find(({ title }) => title === section)?.body ?? '';
}

const place = ({ title }: TextSection) => {
  const index = designSections.findIndex((section) => section === title);
  return index < 0 ? designSections.length : index;
};

const cleanBody = (body: string) => body.replace(/^## /gm, '### ').trim();

export function writeSection(text: string, section: DesignSection, body: string): string {
  const [intro, ...rest] = sectionsOf(text).map((part) => (part.title === null ? { ...part, title: 'Design' } : part));
  const merged = mergeSame(intro ? [intro, ...rest] : []);
  return [...merged.filter(({ title }) => title !== section), { title: section, body: cleanBody(body) }]
    .filter((part) => part.body !== '')
    .sort((a, b) => place(a) - place(b))
    .map((part) => `## ${part.title ?? ''}\n\n${part.body}`)
    .join('\n\n');
}

export function criteriaOf(text: string): string[] {
  return sectionBody(text, 'Done when')
    .split('\n')
    .flatMap((line) => (line.startsWith('- ') ? [line.slice(2).trim()] : []));
}

export function lastApproval({ approvals }: Pick<DesignText, 'approvals'>): DesignApproval | null {
  return approvals.at(-1) ?? null;
}

export function numberedVersions({ versions }: Pick<DesignText, 'versions'>): NumberedVersion[] {
  return versions.map((version, index) => ({ ...version, number: index + 1 }));
}

const NO_PICTURES: DesignPictures = {};

function sameContent(design: DesignText, version: number): boolean {
  return textOf(design, version) === textOf(design) && sameAs(picturesOf(design, version), picturesOf(design));
}

const sameAs = (one: DesignPictures, other: DesignPictures) => JSON.stringify(one) === JSON.stringify(other);

export function changesSinceApproval(design: DesignText): NumberedVersion[] {
  const approval = lastApproval(design);
  if (!approval || sameContent(design, approval.version)) return [];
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

export function picturesOf(design: Pick<DesignText, 'versions'>, version = currentVersion(design)): DesignPictures {
  return design.versions[version - 1]?.pictures ?? NO_PICTURES;
}

export function saveVersion<T extends DesignText>(design: T, version: DesignVersion): T {
  const kept = design.versions.at(-1)?.pictures;
  const pictures = version.pictures ?? kept;
  if (version.text === textOf(design) && sameAs(pictures ?? NO_PICTURES, kept ?? NO_PICTURES)) return design;
  return { ...design, versions: [...design.versions, { ...version, ...(pictures ? { pictures } : {}) }] };
}
