export interface RowActions {
  onSelect: (runId: string) => void;
  onOpenPr: (runId: string) => void;
  onShowUncommitted: (runId: string) => void;
}
