import { isValidElement, useMemo, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CodeBlock } from './CodeBlock';
import { linkedPieces, type SplitText } from './linkedPieces';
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

const COMPONENTS: Components = {
  p: ({ children }) => <p className="my-1.5 first:mt-0 last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="my-1.5 list-disc space-y-0.5 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="my-1.5 list-decimal space-y-0.5 pl-5">{children}</ol>,
  h1: ({ children }) => <h3 className="mt-3 mb-1 text-style-heading">{children}</h3>,
  h2: ({ children }) => <h3 className="mt-3 mb-1 text-style-heading">{children}</h3>,
  h3: ({ children }) => <h4 className="mt-2 mb-1 text-style-subheading">{children}</h4>,
  blockquote: ({ children }) => (
    <blockquote className="my-1.5 border-l-(length:--token-line-width-quote) border-border-strong pl-3 text-text-secondary">
      {children}
    </blockquote>
  ),
  a: ({ href, children }) => <ExternalLink href={href}>{children}</ExternalLink>,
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

export type RenderLink = (href: string, children: ReactNode) => ReactNode | undefined;

interface MarkdownProps {
  children: string;
  renderLink?: RenderLink;
  splitText?: SplitText;
}

export function Markdown({ children, renderLink, splitText }: MarkdownProps) {
  const components = useMemo<Components>(
    () =>
      renderLink
        ? {
            ...COMPONENTS,
            a: ({ href, children: text }) => renderLink(href ?? '', text) ?? <ExternalLink href={href}>{text}</ExternalLink>,
          }
        : COMPONENTS,
    [renderLink],
  );
  return (
    <div className="[overflow-wrap:anywhere]">
      <ReactMarkdown remarkPlugins={splitText ? [remarkGfm, linkedPieces(splitText)] : [remarkGfm]} components={components}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
