import { ChevronRight, FileText, Folder } from 'lucide-react';
import { useState } from 'react';
import type { FileChange } from '@/domain/types';
import { cx, focusRing } from '@/ui';

interface FolderNode {
  name: string;
  path: string;
  folders: FolderNode[];
  files: FileChange[];
}

function emptyFolder(name: string, path: string): FolderNode {
  return { name, path, folders: [], files: [] };
}

function folderFor(root: FolderNode, parts: readonly string[]): FolderNode {
  let node = root;
  for (const part of parts) {
    const path = node.path ? `${node.path}/${part}` : part;
    let next = node.folders.find((folder) => folder.name === part);
    if (!next) {
      next = emptyFolder(part, path);
      node.folders.push(next);
    }
    node = next;
  }
  return node;
}

function joinSingleFolders(node: FolderNode): FolderNode {
  const folders = node.folders.map(joinSingleFolders);
  const only = folders[0];
  if (node.path && folders.length === 1 && node.files.length === 0 && only) {
    return { ...only, name: `${node.name}/${only.name}` };
  }
  return { ...node, folders };
}

export function buildFileTree(files: readonly FileChange[]): FolderNode {
  const root = emptyFolder('', '');
  for (const file of files) {
    const parts = file.path.split('/');
    folderFor(root, parts.slice(0, -1)).files.push(file);
  }
  return joinSingleFolders(root);
}

function totals(node: FolderNode): { added: number; removed: number } {
  return [...node.folders.map(totals), ...node.files].reduce(
    (sum, item) => ({ added: sum.added + item.added, removed: sum.removed + item.removed }),
    { added: 0, removed: 0 },
  );
}

function LineCounts({ added, removed }: { added: number; removed: number }) {
  return (
    <span className="ml-auto shrink-0 text-style-code tabular-nums">
      <span className="text-success-text">+{added}</span> <span className="text-danger-text">−{removed}</span>
    </span>
  );
}

interface TreeProps {
  selectedPath: string | undefined;
  onSelect: ((path: string) => void) | null;
}

const rowClass = 'flex w-full items-center gap-1.5 rounded-control py-1.5 pr-3 text-left';

function indent(depth: number) {
  return { paddingLeft: `${String(0.75 + depth * 1.1)}rem` };
}

function FileNode({ file, depth, selectedPath, onSelect }: TreeProps & { file: FileChange; depth: number }) {
  const name = file.path.split('/').at(-1) ?? file.path;
  const content = (
    <>
      <FileText size={14} aria-hidden className="shrink-0 text-text-muted" />
      <span className="min-w-0 truncate text-style-code text-text">{name}</span>
      {file.uncommitted && <span className="shrink-0 text-style-caption">uncommitted</span>}
      <LineCounts added={file.added} removed={file.removed} />
    </>
  );
  if (!onSelect)
    return (
      <li className={rowClass} style={indent(depth)} aria-label={file.path}>
        {content}
      </li>
    );
  const selected = file.path === selectedPath;
  return (
    <li>
      <button
        type="button"
        aria-label={file.path}
        aria-pressed={selected}
        style={indent(depth)}
        onClick={() => onSelect(file.path)}
        className={cx(rowClass, focusRing, 'cursor-pointer transition-colors', selected ? 'bg-highlight' : 'hover:bg-hover')}>
        {content}
      </button>
    </li>
  );
}

function FolderRow({ node, depth, ...tree }: TreeProps & { node: FolderNode; depth: number }) {
  const [open, setOpen] = useState(true);
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        style={indent(depth)}
        onClick={() => setOpen(!open)}
        className={cx(rowClass, focusRing, 'cursor-pointer hover:bg-hover')}>
        <ChevronRight size={14} aria-hidden className={cx('shrink-0 transition-transform', open && 'rotate-90')} />
        <Folder size={14} aria-hidden className="shrink-0 text-text-muted" />
        <span className="min-w-0 truncate text-style-code text-text-secondary">{node.name}</span>
        <LineCounts {...totals(node)} />
      </button>
      {open && <FolderContents node={node} depth={depth + 1} {...tree} />}
    </li>
  );
}

function FolderContents({ node, depth, ...tree }: TreeProps & { node: FolderNode; depth: number }) {
  return (
    <ul>
      {node.folders.map((folder) => (
        <FolderRow key={folder.path} node={folder} depth={depth} {...tree} />
      ))}
      {node.files.map((file) => (
        <FileNode key={file.path} file={file} depth={depth} {...tree} />
      ))}
    </ul>
  );
}

export function FileTree({ files, ...tree }: TreeProps & { files: readonly FileChange[] }) {
  return (
    <div className="overflow-hidden border rounded-panel border-border py-1">
      <FolderContents node={buildFileTree(files)} depth={0} {...tree} />
    </div>
  );
}
