import { ChevronDown, ChevronRight, Code2, Maximize2, Network } from 'lucide-react';
import { useState } from 'react';
import type { ChangeDiagramSpec } from '@/domain/types';
import { Badge, Button, cx, Dialog, focusRing } from '@/ui';
import { CodeBlock } from '@/ui/CodeBlock';
import { cssColor, useThemeKey } from '@/ui/cssColor';
import { MermaidDiagram } from '@/ui/MermaidDiagram';

function resolveClassDefs(): string {
  const addedFill = cssColor('--color-success-soft', 'Canvas');
  const addedText = cssColor('--color-success-text', 'CanvasText');
  const changedFill = cssColor('--color-attention-soft', 'Canvas');
  const changedText = cssColor('--color-attention-text', 'CanvasText');
  const removedFill = cssColor('--color-danger-soft', 'Canvas');
  const removedText = cssColor('--color-danger-text', 'CanvasText');
  const surface = cssColor('--color-surface', 'Canvas');
  const border = cssColor('--color-border', 'GrayText');
  const mutedText = cssColor('--color-text-secondary', 'GrayText');
  return [
    `classDef added fill:${addedFill},stroke:${addedText},stroke-width:1.5px,color:${addedText},rx:2,ry:2;`,
    `classDef changed fill:${changedFill},stroke:${changedText},stroke-width:1.5px,color:${changedText},rx:2,ry:2;`,
    `classDef removed fill:${removedFill},stroke:${removedText},stroke-width:1.5px,stroke-dasharray:5 3,color:${removedText},rx:2,ry:2;`,
    `classDef unchanged fill:${surface},stroke:${border},stroke-width:1px,color:${mutedText},rx:2,ry:2;`,
  ].join('\n');
}

function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Badge tone="done">Added</Badge>
      <Badge tone="attention">Changed</Badge>
      <Badge tone="danger">Removed</Badge>
      <Badge tone="quiet">Unchanged</Badge>
    </div>
  );
}

export function ChangeDiagramCard({ spec }: { spec: ChangeDiagramSpec }) {
  useThemeKey();
  const [open, setOpen] = useState(true);
  const [showSource, setShowSource] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const styledCode = `${spec.code}\n${resolveClassDefs()}`;

  return (
    <div className="overflow-hidden border rounded-panel border-border bg-surface-elevated">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-divider bg-surface-subtle px-3 py-2">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
          className={cx('flex cursor-pointer items-center gap-1.5 text-style-label text-heading', focusRing)}>
          {open ? <ChevronDown size={15} aria-hidden /> : <ChevronRight size={15} aria-hidden />}
          <Network size={15} aria-hidden className="text-text-muted" />
          <span>{spec.title}</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <Legend />
          <Button size="sm" variant="ghost" onClick={() => setShowSource((prev) => !prev)} aria-pressed={showSource}>
            <Code2 size={14} aria-hidden />
            Source
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setExpanded(true)}>
            <Maximize2 size={14} aria-hidden />
            Expand
          </Button>
        </div>
      </div>

      {open ? (
        <div className="bg-surface p-3">
          {showSource ? <CodeBlock code={spec.code} language="mermaid" /> : <MermaidDiagram code={styledCode} />}
          {spec.caption ? <p className="mt-2 text-style-caption text-text-secondary">{spec.caption}</p> : null}
        </div>
      ) : null}

      <Dialog open={expanded} title={spec.title} className="max-w-6xl" onClose={() => setExpanded(false)}>
        <div className="space-y-3">
          <Legend />
          <div className="max-h-[70vh] overflow-auto bg-surface p-3">
            <MermaidDiagram code={styledCode} />
          </div>
          {spec.caption ? <p className="text-style-caption text-text-secondary">{spec.caption}</p> : null}
        </div>
      </Dialog>
    </div>
  );
}
