import { useState } from 'react';

type BoardDialog = 'archive' | 'manager';

export function useBoardDialog(boardId: string) {
  const [dialog, setDialog] = useState<{ kind: BoardDialog; boardId: string } | null>(null);
  if (dialog && dialog.boardId !== boardId) setDialog(null);
  return {
    dialog: dialog?.kind ?? null,
    openDialog: (kind: BoardDialog) => setDialog({ kind, boardId }),
    closeDialog: () => setDialog(null),
  };
}
