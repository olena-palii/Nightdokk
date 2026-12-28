export interface TextPiece {
  text: string;
  href: string | null;
}

export type SplitText = (text: string) => readonly TextPiece[];

interface MarkdownNode {
  type: string;
  value?: string;
  url?: string;
  children?: MarkdownNode[];
}

const LINKS = ['link', 'linkReference'];

function pieceNode({ text, href }: TextPiece): MarkdownNode {
  const words = { type: 'text', value: text };
  return href === null ? words : { type: 'link', url: href, children: [words] };
}

function linkPieces(node: MarkdownNode, split: SplitText): void {
  if (LINKS.includes(node.type)) return;
  node.children = node.children?.flatMap((child) => {
    if (child.type === 'text') return split(child.value ?? '').map(pieceNode);
    linkPieces(child, split);
    return [child];
  });
}

export function linkedPieces(split: SplitText) {
  return () => (tree: MarkdownNode) => linkPieces(tree, split);
}
