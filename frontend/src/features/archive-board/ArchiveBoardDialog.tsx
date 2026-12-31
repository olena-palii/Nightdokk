import type { Board } from '@/domain/types';
import { managerOfBoard } from '@/domain/managerBoards';
import { useManagersStore } from '@/store/managers';
import { Button, Dialog } from '@/ui';
import { useOpenTicketsNote } from './useOpenTicketsNote';

export function ArchiveBoardDialog({ board, onClose, onArchive }: { board: Board; onClose: () => void; onArchive: () => void }) {
  const manager = managerOfBoard(useManagersStore().managers, board.id);
  const openTickets = useOpenTicketsNote(board.id);
  return (
    <Dialog
      open
      title={`Archive board: ${board.name}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Go back</Button>
          <Button
            variant="primary"
            onClick={() => {
              onArchive();
              onClose();
            }}>
            Archive
          </Button>
        </>
      }>
      <div className="space-y-2 text-style-body">
        {openTickets ? <p>{openTickets}</p> : null}
        <p>
          {manager ? `Its manager ${manager.name} stops working and goes to the archive too. ` : null}
          You can restore {manager ? 'them together' : 'it'} later.
        </p>
      </div>
    </Dialog>
  );
}
