import { patchById } from '@/domain/lists';
import { useCallback, useMemo, useState } from 'react';
import { INITIAL_INBOX } from '@/mocks/mockData';
import type { NewIdea } from '@/domain/designs';
import type { InboxStore } from '@/store/inbox';
import { inboxTitle } from '@/domain/inbox';
import { NOW, TODAY } from '@/domain/today';
import type {
  InboxImage,
  Board,
  BoardTask,
  InboxConversion,
  InboxItem,
  InboxTarget,
  IssueRecord,
  PrototypeProject,
  Story,
} from '@/domain/types';
import type { Setter } from './setter';

interface InboxSources {
  inbox: readonly InboxItem[];
  projects: readonly PrototypeProject[];
  selectedProjectIds: readonly string[];
  boards: readonly Board[];
  stories: readonly Story[];
  nextKey: (projectId: string) => string;
  addNote: (input: { title: string; projectId: string | null; images?: readonly InboxImage[] }) => string;
  createIdea: (input: NewIdea) => string;
  removeIdea: (id: string) => void;
  setInbox: Setter<InboxItem[]>;
  lastInboxConversion: InboxConversion | null;
  setLastInboxConversion: Setter<InboxConversion | null>;
  filedItem: FiledItem | null;
  setFiledItem: Setter<FiledItem | null>;
  setIssues: Setter<IssueRecord[]>;
  setBoards: Setter<Board[]>;
  setStories: Setter<Story[]>;
  setTasks: Setter<BoardTask[]>;
}

function homeForTask(
  project: PrototypeProject,
  { boards, stories, nextKey }: Pick<InboxSources, 'boards' | 'stories' | 'nextKey'>,
  stamp: string,
): { board: Board; story: Story } {
  const board = boards.find((entry) => entry.projectId === project.id && !entry.archived) ?? {
    id: `brd-${stamp}`,
    key: nextKey(project.id),
    projectId: project.id,
    name: `${project.name} Board`,
  };
  const story = stories.find((entry) => entry.boardId === board.id) ?? {
    id: `st-${stamp}`,
    key: nextKey(project.id),
    boardId: board.id,
    title: 'Inbox',
  };
  return { board, story };
}

function useConvertInboxItem({
  inbox,
  projects,
  selectedProjectIds,
  boards,
  stories,
  nextKey,
  addNote,
  createIdea,
  setInbox,
  setLastInboxConversion,
  setFiledItem,
  setIssues,
  setBoards,
  setStories,
  setTasks,
}: InboxSources) {
  const convertInboxItem = useCallback(
    (id: string, target: InboxTarget) => {
      const item = inbox.find((entry) => entry.id === id);
      const projectId = item?.projectId ?? selectedProjectIds[0];
      const project = projects.find((entry) => entry.id === projectId);
      if (!item || !project) return;
      const text = inboxTitle(item);
      const images = item.images ?? [];
      const stamp = String(Date.now());
      if (target === 'note') {
        const noteId = addNote({ title: text, projectId: project.id, images });
        setLastInboxConversion({ text, target, noteId, place: project.vaultFolder, images: images.length });
      } else if (target === 'idea') {
        const designId = createIdea({ title: ideaTitle(text), text: item.text, projectId: project.id, images });
        setLastInboxConversion({ text, target, designId, place: project.name, images: images.length });
      } else if (target === 'issue') {
        const issueId = `iss-${stamp}`;
        const key = nextKey(project.id);
        setIssues((previous) => [inboxIssue({ id: issueId, key, projectId: project.id, title: text, images }), ...previous]);
        setLastInboxConversion({ text, target, issueId, place: project.name, images: images.length });
      } else {
        const { board, story } = homeForTask(project, { boards, stories, nextKey }, stamp);
        const key = nextKey(project.id);
        setBoards((previous) => (previous.includes(board) ? previous : [...previous, board]));
        setStories((previous) => (previous.includes(story) ? previous : [...previous, story]));
        setTasks((previous) => [
          ...previous,
          {
            id: `tsk-${stamp}`,
            key,
            boardId: board.id,
            storyId: story.id,
            title: text,
            work: { kind: 'human', column: 'backlog' },
            priority: null,
            waitsFor: [],
            ...withImages(images),
          },
        ]);
        setLastInboxConversion({ text, target, boardId: board.id, place: board.name, images: images.length });
      }
      setFiledItem(takenFrom(inbox, item));
      setInbox((previous) => previous.filter((entry) => entry.id !== id));
    },
    [
      addNote,
      boards,
      createIdea,
      inbox,
      nextKey,
      projects,
      selectedProjectIds,
      setBoards,
      setFiledItem,
      setInbox,
      setIssues,
      setLastInboxConversion,
      setStories,
      setTasks,
      stories,
    ],
  );

  return convertInboxItem;
}

const ideaTitle = (text: string) => text.split('\n', 1)[0] ?? text;

interface FiledItem {
  item: InboxItem;
  nextIds: readonly string[];
}

function takenFrom(inbox: readonly InboxItem[], item: InboxItem): FiledItem {
  return { item, nextIds: inbox.slice(inbox.indexOf(item) + 1).map(({ id }) => id) };
}

function putBack(inbox: readonly InboxItem[], { item, nextIds }: FiledItem): InboxItem[] {
  const place = inbox.findIndex(({ id }) => nextIds.includes(id));
  return place === -1 ? [...inbox, item] : [...inbox.slice(0, place), item, ...inbox.slice(place)];
}

const withImages = (images: readonly InboxImage[]) => (images.length > 0 ? { images } : {});

function inboxIssue({
  id,
  key,
  projectId,
  title,
  images,
}: {
  id: string;
  key: string;
  projectId: string;
  title: string;
  images: readonly InboxImage[];
}): IssueRecord {
  return {
    id,
    key,
    source: 'review',
    projectId,
    runId: null,
    title,
    severity: 'P2',
    tags: [],
    date: TODAY,
    time: NOW,
    state: 'open',
    taskIds: [],
    ...withImages(images),
  };
}

function toInboxImage(file: File, id: string): InboxImage {
  return { id, name: file.name || 'screenshot.png', url: typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : '' };
}

function useInboxActions(sources: InboxSources) {
  const { selectedProjectIds, setInbox, lastInboxConversion, setLastInboxConversion, filedItem, removeIdea } = sources;
  const captureToInbox = useCallback(
    (text: string, files: readonly File[] = []) => {
      const trimmed = text.trim();
      if (!trimmed && files.length === 0) return;
      const projectId = selectedProjectIds.length === 1 ? (selectedProjectIds[0] ?? null) : null;
      const id = `inb-${String(Date.now())}`;
      const images = files.map((file, index) => toInboxImage(file, `${id}-${String(index)}`));
      setInbox((previous) => [{ id, text: trimmed, projectId, createdMinAgo: 0, ...(images.length > 0 ? { images } : {}) }, ...previous]);
    },
    [selectedProjectIds, setInbox],
  );

  const setInboxProject = useCallback(
    (id: string, projectId: string | null) => setInbox((previous) => patchById(previous, id, { projectId })),
    [setInbox],
  );

  const dismissInboxItem = useCallback((id: string) => setInbox((previous) => previous.filter((item) => item.id !== id)), [setInbox]);

  const clearInboxConversion = useCallback(() => setLastInboxConversion(null), [setLastInboxConversion]);

  const undoInboxIdea = useCallback(() => {
    if (lastInboxConversion?.target !== 'idea' || !filedItem) return;
    removeIdea(lastInboxConversion.designId);
    setInbox((previous) => putBack(previous, filedItem));
    clearInboxConversion();
  }, [clearInboxConversion, filedItem, lastInboxConversion, removeIdea, setInbox]);

  const convertInboxItem = useConvertInboxItem(sources);
  return useMemo(
    () => ({ captureToInbox, setInboxProject, dismissInboxItem, clearInboxConversion, undoInboxIdea, convertInboxItem }),
    [captureToInbox, setInboxProject, dismissInboxItem, clearInboxConversion, undoInboxIdea, convertInboxItem],
  );
}

type OwnState = 'inbox' | 'setInbox' | 'lastInboxConversion' | 'setLastInboxConversion' | 'filedItem' | 'setFiledItem';

export function useMockInbox(sources: Omit<InboxSources, OwnState>) {
  const [inbox, setInbox] = useState<InboxItem[]>(INITIAL_INBOX);
  const [lastInboxConversion, setLastInboxConversion] = useState<InboxConversion | null>(null);
  const [filedItem, setFiledItem] = useState<FiledItem | null>(null);
  const actions = useInboxActions({
    ...sources,
    inbox,
    setInbox,
    lastInboxConversion,
    setLastInboxConversion,
    filedItem,
    setFiledItem,
  });
  const store = useMemo<InboxStore>(() => ({ inbox, lastInboxConversion, ...actions }), [inbox, lastInboxConversion, actions]);
  return { store };
}
