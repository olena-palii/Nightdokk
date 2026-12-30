import { useState } from 'react';
import type { Ticket } from '@/domain/types';
import { useBoardsStore } from '@/store/boards';
import { FileDropZone, addAttachments } from '@/ui';
import { FileTiles, type TileFile } from './FileTiles';

export function TaskFiles({ ticket }: { ticket: Ticket }) {
  const { setTicketFiles } = useBoardsStore();
  const [problem, setProblem] = useState<string | null>(null);
  const files = ticket.files ?? [];
  const tiles: TileFile[] = [
    ...(ticket.images ?? []).map(({ id, name, url }) => ({ id, name, source: url })),
    ...files.map((file, index) => ({
      id: `file-${String(index)}`,
      name: file.name,
      source: file,
      onRemove: () =>
        setTicketFiles(
          ticket.id,
          files.filter((kept) => kept !== file),
        ),
    })),
  ];

  const attach = (incoming: readonly File[]) => {
    if (incoming.length === 0) return;
    const result = addAttachments(files, incoming);
    setTicketFiles(ticket.id, result.files);
    setProblem(result.problem);
  };

  return (
    <section aria-label="Attachments" className="space-y-2">
      <h3 className="text-style-heading">Attachments</h3>
      <FileDropZone inputLabel="Files to attach" compact={tiles.length > 0} onFiles={attach}>
        {tiles.length > 0 ? <FileTiles files={tiles} /> : null}
      </FileDropZone>
      {problem ? (
        <p role="alert" className="text-style-caption text-danger-text">
          {problem}
        </p>
      ) : null}
    </section>
  );
}
