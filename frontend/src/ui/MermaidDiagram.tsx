import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import { CodeBlock } from './CodeBlock';
import { cssColor, cssFontSize, useThemeKey } from './cssColor';

type Drawn = { svg: string } | { error: string } | null;

const NODE_PADDING = 14;
const svgCache = new Map<string, string>();

async function draw(id: string, code: string): Promise<string> {
  const { default: mermaid } = await import('mermaid');
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'base',
    fontFamily: 'inherit',
    flowchart: { curve: 'basis', padding: NODE_PADDING, nodeSpacing: 36, rankSpacing: 46, useMaxWidth: true },
    themeVariables: {
      primaryColor: cssColor('--color-surface-elevated', 'Canvas'),
      primaryTextColor: cssColor('--color-heading', 'CanvasText'),
      primaryBorderColor: cssColor('--color-border-strong', 'GrayText'),
      lineColor: cssColor('--color-text-muted', 'GrayText'),
      secondaryColor: cssColor('--color-surface-muted', 'Canvas'),
      tertiaryColor: cssColor('--color-surface', 'Canvas'),
      fontSize: cssFontSize('--token-size-label', '13px'),
    },
  });
  const { svg } = await mermaid.render(id, code);
  return svg;
}

function SmoothHeight({ children }: { children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    const box = inner.current;
    if (!box || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => setHeight(box.offsetHeight));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      className="overflow-hidden transition-[height] duration-200 ease-out motion-reduce:transition-none"
      style={height === null ? undefined : { height }}>
      <div ref={inner} className="flow-root">
        {children}
      </div>
    </div>
  );
}

export function MermaidDiagram({ code }: { code: string }) {
  return (
    <SmoothHeight>
      <DiagramContent code={code} />
    </SmoothHeight>
  );
}

function DiagramContent({ code }: { code: string }) {
  const id = `mermaid-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const cacheKey = `${useThemeKey()}\n${code}`;
  const cached = svgCache.get(cacheKey);
  const [drawn, setDrawn] = useState<Drawn>(() => (cached ? { svg: cached } : null));
  useEffect(() => {
    const hit = svgCache.get(cacheKey);
    if (hit) {
      setDrawn({ svg: hit });
      return undefined;
    }
    let current = true;
    draw(id, code).then(
      (svg) => {
        svgCache.set(cacheKey, svg);
        if (current) setDrawn({ svg });
      },
      (error: unknown) => {
        if (current) setDrawn({ error: error instanceof Error ? error.message : String(error) });
      },
    );
    return () => {
      current = false;
    };
  }, [cacheKey, id, code]);

  if (drawn && 'svg' in drawn) {
    return (
      <figure
        role="img"
        aria-label="Diagram"
        className="my-2 overflow-x-auto border rounded-panel border-border bg-surface p-3 transition-opacity duration-200 ease-out starting:opacity-0 motion-reduce:transition-none [&_.node_*]:filter-none! [&_svg]:mx-auto [&_svg]:max-w-full"
        dangerouslySetInnerHTML={{ __html: drawn.svg }}
      />
    );
  }
  if (drawn && 'error' in drawn) {
    return (
      <div className="my-2 space-y-1">
        <CodeBlock code={code} language="mermaid" />
        <p role="alert" className="text-style-caption text-danger-text">
          The diagram could not be drawn: {drawn.error}
        </p>
      </div>
    );
  }
  return (
    <div
      role="status"
      className="my-2 flex min-h-24 items-center justify-center border rounded-panel border-border bg-surface p-3 text-style-caption text-text-muted motion-safe:animate-pulse">
      Drawing the diagram…
    </div>
  );
}
