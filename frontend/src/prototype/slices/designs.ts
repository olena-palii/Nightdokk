import { useCallback, useMemo, useState } from 'react';
import { acceptProof, addIdea, approveDesign, moveDesign, writeDesign, type Design, type DesignBook, type NewIdea } from '@/domain/designs';
import { answerDesign, draftDesignAnswer, leadApproval } from '@/domain/designQuestions';
import type { DesignApprover } from '@/domain/leadSetup';
import { storyRefusal, withStartedWork } from '@/domain/designStories';
import { updateById } from '@/domain/lists';
import { NOW, TODAY } from '@/domain/today';
import { INITIAL_DESIGNS, LAST_DESIGN_NUMBER } from '@/mocks/designs';
import type { BoardsStore } from '@/store/boards';
import type { DesignsStore } from '@/store/designs';

const AT = `${TODAY} ${NOW}`;
const INITIAL_BOOK: DesignBook = { designs: INITIAL_DESIGNS, lastNumber: LAST_DESIGN_NUMBER };

export type ApprovalRule = (projectId: string) => { approver: DesignApprover; lead: string };

function approvedByLeads(book: DesignBook, ruleOf: ApprovalRule): DesignBook {
  const designs = book.designs.map((design) => {
    const { approver, lead } = ruleOf(design.projectId);
    return leadApproval(design, approver, lead, AT);
  });
  return designs.some((design, index) => design !== book.designs[index]) ? { ...book, designs } : book;
}

export function useMockDesigns({ boards, tickets }: Pick<BoardsStore, 'boards' | 'tickets'>, ruleOf: ApprovalRule) {
  const [book, setBook] = useState(() => approvedByLeads(INITIAL_BOOK, ruleOf));
  const [seenTickets, setSeenTickets] = useState(tickets);
  if (tickets !== seenTickets) {
    setSeenTickets(tickets);
    const designs = withStartedWork(book.designs, seenTickets, tickets, AT);
    if (designs !== book.designs) setBook({ ...book, designs });
  }
  const approved = approvedByLeads(book, ruleOf);
  if (approved !== book) setBook(approved);

  const change = useCallback(
    (id: string, next: (design: Design) => Design) =>
      setBook((previous) => ({ ...previous, designs: updateById(previous.designs, id, next) })),
    [],
  );

  const createIdea = useCallback(
    (input: NewIdea): string => {
      const next = addIdea(book, input, AT);
      setBook(next);
      return `design-${String(next.lastNumber)}`;
    },
    [book],
  );

  const chooseDesign = useCallback(
    (storyId: string, id: string) => {
      const design = book.designs.find((item) => item.id === id);
      const story = tickets.find((ticket) => ticket.id === storyId);
      if (!design || !story) throw new Error(`Unknown design ${id} or story ${storyId}`);
      const refusal = storyRefusal(design, story, { designs: book.designs, tickets, boards });
      if (refusal) throw new Error(refusal);
      change(id, (current) => ({ ...current, storyId }));
    },
    [boards, book.designs, change, tickets],
  );

  const actions = useMemo<Omit<DesignsStore, 'designs' | 'createIdea' | 'chooseDesign'>>(
    () => ({
      write: (id, version) => change(id, (design) => writeDesign(design, { ...version, at: AT })),
      approveVersion: (id, version) => change(id, (design) => approveDesign(design, version, AT)),
      draftAnswer: (id, question, draft) => change(id, (design) => draftDesignAnswer(design, question, draft)),
      answerQuestions: (id) => change(id, (design) => answerDesign(design, ruleOf(design.projectId).approver, AT)),
      removeDesign: (storyId) =>
        setBook((previous) => ({
          ...previous,
          designs: previous.designs.map((design) => (design.storyId === storyId ? { ...design, storyId: null } : design)),
        })),
      acceptProof: (id, proofId) => change(id, (design) => acceptProof(design, proofId)),
      moveTo: (id, status, text = '') => change(id, (design) => moveDesign(design, status, text, AT)),
    }),
    [change, ruleOf],
  );

  const store = useMemo<DesignsStore>(
    () => ({ designs: book.designs, createIdea, chooseDesign, ...actions }),
    [book.designs, createIdea, chooseDesign, actions],
  );
  return { store };
}
