interface MarkedNode {
  type: string;
  position?: { start: { offset?: number }; end: { offset?: number } };
  data?: { hProperties?: Record<string, string> };
  children?: MarkedNode[];
}

const FIRST_LINE = ['listItem', 'heading', 'tableRow'];

function isMarked({ type, position }: MarkedNode, source: string, wanted: readonly string[]): boolean {
  const lines = source
    .slice(position?.start.offset, position?.end.offset)
    .split('\n')
    .map((line) => line.trim());
  if (type === 'paragraph') return lines.some((line) => wanted.includes(line));
  return FIRST_LINE.includes(type) && wanted.includes(lines[0] ?? '');
}

function markNodes(node: MarkedNode, source: string, wanted: readonly string[]): void {
  if (isMarked(node, source, wanted)) node.data = { ...node.data, hProperties: { ...node.data?.hProperties, className: 'marked-line' } };
  node.children?.forEach((child) => markNodes(child, source, wanted));
}

export function markedLines(lines: readonly string[]) {
  return () => (tree: MarkedNode, file: { value: unknown }) => markNodes(tree, String(file.value), lines);
}
