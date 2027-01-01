import { isValidElement, useMemo, type ReactNode } from 'react';
import ReactMarkdown, { type Components, type ExtraProps } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CodeBlock } from './CodeBlock';
import { cx } from './cx';
import { lineBreaks } from './lineBreaks';
import { linkedPieces, type SplitText } from './linkedPieces';
import { markedLines } from './markedLines';
import { MermaidDiagram } from './MermaidDiagram';

function fencedCode(children: ReactNode): { code: string; language?: string } {
  const child = Array.isArray(children) ? (children as unknown[])[0] : children;
  if (!isValidElement<{ className?: string; children?: ReactNode }>(child)) return { code: '' };
  const language = /language-([\w+-]+)/.exec(child.props.className ?? '')?.[1];
  const text = Array.isArray(child.props.children)
    ? (child.props.children as unknown[]).join('')
    : typeof child.props.children === 'string'
      ? child.props.children
      : '';
  return { code: text.replace(/\n$/, ''), language };
}

function FencedBlock({ code, language }: { code: string; language?: string }) {
  return language === 'mermaid' ? <MermaidDiagram code={code} /> : <CodeBlock code={code} language={language} />;
}

function ExternalLink({ href, children }: { href: string | undefined; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="underline">
      {children}
    </a>
  );
}

function Paragraph({ className, children }: { className?: string; children: ReactNode }) {
  return <p className={cx('my-1.5 first:mt-0 last:mb-0', className)}>{children}</p>;
}

const COMPONENTS: Components = {
  p: ({ className, children }) => <Paragraph className={className}>{children}</Paragraph>,
  ul: ({ children }) => <ul className="my-1.5 list-disc space-y-0.5 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="my-1.5 list-decimal space-y-0.5 pl-5">{children}</ol>,
  h1: ({ className, children }) => <h3 className={cx('mt-3 mb-1 text-style-heading', className)}>{children}</h3>,
  h2: ({ className, children }) => <h3 className={cx('mt-3 mb-1 text-style-heading', className)}>{children}</h3>,
  h3: ({ className, children }) => <h4 className={cx('mt-2 mb-1 text-style-subheading', className)}>{children}</h4>,
  blockquote: ({ children }) => (
    <blockquote className="my-1.5 border-l-(length:--token-line-width-quote) border-border-strong pl-3 text-text-secondary">
      {children}
    </blockquote>
  ),
  code: ({ children }) => <code className="bg-surface-subtle px-1 rounded-badge py-0.5 text-style-code">{children}</code>,
  pre: ({ children }) => <FencedBlock {...fencedCode(children)} />,
  table: ({ children }) => (
    <div className="my-2 overflow-x-auto">
      <table className="text-style-label">{children}</table>
    </div>
  ),
  th: ({ children }) => <th className="border-b border-divider px-2 py-1 text-left">{children}</th>,
  td: ({ children }) => <td className="border-b border-divider px-2 py-1">{children}</td>,
};

function onlyImage(node: ExtraProps['node']): string | null {
  const [child, ...others] = node?.children ?? [];
  if (others.length > 0 || child?.type !== 'element' || child.tagName !== 'img') return null;
  return typeof child.properties.src === 'string' ? child.properties.src : '';
}

export type RenderLink = (href: string, children: ReactNode) => ReactNode | undefined;

interface MarkdownProps {
  children: string;
  keepLines?: boolean;
  renderLink?: RenderLink;
  splitText?: SplitText;
  marked?: readonly string[];
  renderPicture?: (src: string) => ReactNode;
}

function componentsWith(renderLink?: RenderLink, renderPicture?: MarkdownProps['renderPicture']): Components {
  const a: Components['a'] = ({ href, children }) =>
    renderLink?.(href ?? '', children) ?? <ExternalLink href={href}>{children}</ExternalLink>;
  if (!renderPicture) return { ...COMPONENTS, a };
  const p: Components['p'] = ({ node, className, children }) => {
    const src = onlyImage(node);
    return src === null ? <Paragraph className={className}>{children}</Paragraph> : renderPicture(src);
  };
  return { ...COMPONENTS, a, p };
}

export function Markdown({ children, keepLines = false, renderLink, splitText, marked = [], renderPicture }: MarkdownProps) {
  const components = useMemo(() => componentsWith(renderLink, renderPicture), [renderLink, renderPicture]);
  return (
    <div className="[overflow-wrap:anywhere]">
      <ReactMarkdown
        remarkPlugins={[
          [remarkGfm, { singleTilde: false }],
          markedLines(marked),
          ...(keepLines ? [lineBreaks] : []),
          ...(splitText ? [linkedPieces(splitText)] : []),
        ]}
        components={components}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
