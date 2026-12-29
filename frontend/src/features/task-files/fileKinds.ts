import { File as AnyFile, FileArchive, FileCode, FileSpreadsheet, FileText, Image, type LucideIcon } from 'lucide-react';

export type FileKind = 'image' | 'text' | 'table' | 'code' | 'archive' | 'other';

export const KIND_ICONS: Record<FileKind, LucideIcon> = {
  image: Image,
  text: FileText,
  table: FileSpreadsheet,
  code: FileCode,
  archive: FileArchive,
  other: AnyFile,
};

const EXTENSIONS: Partial<Record<FileKind, readonly string[]>> = {
  text: ['txt', 'md', 'log', 'pdf', 'doc', 'docx'],
  table: ['csv', 'tsv', 'xls', 'xlsx'],
  code: ['ts', 'tsx', 'js', 'jsx', 'py', 'json', 'yaml', 'yml', 'toml', 'sh', 'sql', 'html', 'css', 'xml'],
  archive: ['zip', 'gz', 'tar', 'tgz', '7z', 'rar'],
};
const NOT_PLAIN = ['pdf', 'doc', 'docx', 'xls', 'xlsx'];

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

export function fileKind({ name, type }: Pick<File, 'name' | 'type'>): FileKind {
  if (type.startsWith('image/')) return 'image';
  const extension = extensionOf(name);
  const kinds = Object.keys(EXTENSIONS) as FileKind[];
  return kinds.find((kind) => EXTENSIONS[kind]?.includes(extension)) ?? (type.startsWith('text/') ? 'text' : 'other');
}

export function isPlainText(file: Pick<File, 'name' | 'type'>): boolean {
  return ['text', 'table', 'code'].includes(fileKind(file)) && !NOT_PLAIN.includes(extensionOf(file.name));
}

export function fileSize(bytes: number): string {
  if (bytes < 1000) return `${String(bytes)} B`;
  return bytes < 999_500 ? `${String(Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`;
}
