interface TextNode {
  type: string;
  value?: string;
  children?: TextNode[];
}

function brokenLines(value: string): TextNode[] {
  return value.split('\n').flatMap((line, index) => {
    const text = { type: 'text', value: line };
    return index === 0 ? [text] : [{ type: 'break' }, text];
  });
}

function breakLines(node: TextNode): void {
  node.children = node.children?.flatMap((child) => {
    if (child.type === 'text') return brokenLines(child.value ?? '');
    breakLines(child);
    return [child];
  });
}

export function lineBreaks() {
  return breakLines;
}
