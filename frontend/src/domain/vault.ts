export type NotePropertyValue = string | number | boolean | readonly string[] | null;

export type NoteProperties = Readonly<Record<string, NotePropertyValue>>;

export type PropertyKind = 'date' | 'link' | 'image' | 'list' | 'number' | 'checkbox' | 'text' | 'empty';

const DATE_KEYS = new Set(['created', 'updated', 'date', 'published']);
const IMAGE_KEYS = new Set(['image', 'cover', 'thumbnail', 'banner']);
const IMAGE_FILE = /\.(png|jpe?g|gif|webp|svg|avif)(\?.*)?$/i;
const URL = /^https?:\/\//i;

export const isSectionFolder = (name: string) => !name.startsWith('_') && !name.startsWith('.');

export function sectionOf(path: string): string | null {
  const slash = path.indexOf('/');
  return slash === -1 ? null : path.slice(0, slash);
}

export const isShownNote = (path: string) => path.split('/').slice(0, -1).every(isSectionFolder);

const isList = (value: NotePropertyValue): value is readonly string[] => Array.isArray(value);

function textKind(key: string, text: string): PropertyKind {
  const name = key.toLowerCase();
  if (DATE_KEYS.has(name) && !Number.isNaN(Date.parse(text))) return 'date';
  if (!URL.test(text)) return 'text';
  return IMAGE_KEYS.has(name) || IMAGE_FILE.test(text) ? 'image' : 'link';
}

export function propertyKind(key: string, value: NotePropertyValue): PropertyKind {
  if (value === null || value === '') return 'empty';
  if (isList(value)) return value.length === 0 ? 'empty' : 'list';
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'checkbox';
  return textKind(key, value);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WRITTEN_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/;

export function formatNoteDate(value: string): string {
  const match = WRITTEN_DATE.exec(value);
  if (!match) return value;
  const [, year = '', month = '', day = '', hour, minute] = match;
  const date = `${String(Number(day))} ${MONTHS[Number(month) - 1] ?? month} ${year}`;
  return hour && minute ? `${date}, ${hour}:${minute}` : date;
}

export function noteTags(properties: NoteProperties): string[] {
  const tags = properties.tags ?? null;
  const list: readonly string[] = isList(tags) ? tags : typeof tags === 'string' ? tags.split(/[\s,]+/) : [];
  return list.map((tag) => tag.replace(/^#/, '')).filter(Boolean);
}

export function noteDate(properties: NoteProperties): string | null {
  for (const key of ['updated', 'created']) {
    const value = properties[key];
    if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) return value;
  }
  return null;
}
