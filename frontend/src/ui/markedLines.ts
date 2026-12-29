interface MarkedNode {
  type: string;
  position?: { start: { offset?: number }; end: { offset?: number } };
  data?: { hProperties?: Record<string, string> };
  children?: MarkedNode[];
}

function markItems(node: MarkedNode, source: string, lines: readonly string[]): void {
  if (node.type === 'listItem' && lines.includes(source.slice(node.position?.start.offset, node.position?.end.offset).trim()))
    node.data = { ...node.data, hProperties: { ...node.data?.hProperties, className: 'marked-line' } };
  node.children?.forEach((child) => markItems(child, source, lines));
}

export function markedLines(lines: readonly string[]) {
  return () => (tree: MarkedNode, file: { value: unknown }) => markItems(tree, String(file.value), lines);
}
