import { useState } from 'react';
import { nameProblem } from '@/domain/managers';
import type { Board } from '@/domain/types';
import { ManagerNameField } from '@/features/manager-name/ManagerNameField';
import { useBoardsStore } from '@/store/boards';
import { useManagersStore } from '@/store/managers';
import { useProjectsStore } from '@/store/projects';
import { Button, Dialog, Select, TextArea } from '@/ui';

interface NewManagerDialogProps {
  board?: Board;
  onClose: () => void;
  onCreated: (id: string) => void;
}

export function NewManagerDialog({ board, onClose, onCreated }: NewManagerDialogProps) {
  const { managers, addManager } = useManagersStore();
  const { addBoard } = useBoardsStore();
  const { projects, isProjectVisible } = useProjectsStore();
  const offered = projects.filter(({ id }) => isProjectVisible(id));
  const [name, setName] = useState('');
  const [goal, setGoal] = useState('');
  const [projectId, setProjectId] = useState(board?.projectId ?? offered[0]?.id ?? '');
  const problem = nameProblem(
    name,
    managers.map((manager) => manager.name),
  );
  const ready = !problem && goal.trim() !== '' && projectId !== '';
  const create = () => {
    if (!ready) return;
    const boardId = board?.id ?? addBoard(projectId, name.trim());
    onCreated(addManager({ name: name.trim(), goal: goal.trim(), projectId, boardId }));
  };
  return (
    <Dialog
      open
      title={board ? `New manager for ${board.name}` : 'New manager'}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!ready} onClick={create}>
            Create manager
          </Button>
        </>
      }>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          create();
        }}>
        <ManagerNameField placeholder="Such as Statement import" value={name} problem={name === '' ? null : problem} onChange={setName} />
        <label className="block space-y-1 text-style-label">
          <span>Goal</span>
          <TextArea
            rows={2}
            placeholder="What is true when the work is done?"
            value={goal}
            onChange={(event) => setGoal(event.target.value)}
          />
        </label>
        {board ? (
          <p className="text-style-caption">The manager stays with this board. You cannot give the board another one later.</p>
        ) : (
          <>
            <div className="space-y-1">
              <p className="text-style-label">Project</p>
              <Select
                aria-label="Project"
                value={projectId}
                options={offered.map((project) => ({ value: project.id, label: project.name }))}
                onChange={setProjectId}
              />
            </div>
            <p className="text-style-caption">The manager gets a board of its own. You cannot change the project later.</p>
          </>
        )}
      </form>
    </Dialog>
  );
}
