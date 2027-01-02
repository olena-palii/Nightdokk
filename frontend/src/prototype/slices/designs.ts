import { useCallback, useMemo, useState } from 'react';
import { addIdea, approveDesign, writeDesign, type Design, type DesignBook, type NewIdea } from '@/domain/designs';
import { answerDesign, draftDesignAnswer, leadApproval, type ApprovalBy } from '@/domain/designQuestions';
import { designFinished } from '@/domain/designStories';
import { updateById } from '@/domain/lists';
import { NOW, TODAY } from '@/domain/today';
import type { Run, Ticket } from '@/domain/types';
import { INITIAL_DESIGNS, LAST_DESIGN_NUMBER } from '@/mocks/designs';
import type { DesignsStore } from '@/store/designs';

const AT = `${TODAY} ${NOW}`;
const INITIAL_BOOK: DesignBook = { designs: INITIAL_DESIGNS, lastNumber: LAST_DESIGN_NUMBER };

export type ApprovalRule = (projectId: string) => ApprovalBy;

interface Work {
  tickets: readonly Ticket[];
  runs: readonly Run[];
}

function approvedByLeads(book: DesignBook, ruleOf: ApprovalRule, work: Work): DesignBook {
  const designs = book.designs.map((design) => {
    return leadApproval(design, ruleOf(design.projectId), AT, designFinished(design, work));
  });
  return designs.some((design, index) => design !== book.designs[index]) ? { ...book, designs } : book;
}

export function useMockDesigns(tickets: readonly Ticket[], ruleOf: ApprovalRule, runs: readonly Run[]) {
  const [book, setBook] = useState(() => approvedByLeads(INITIAL_BOOK, ruleOf, { tickets, runs }));
  const approved = approvedByLeads(book, ruleOf, { tickets, runs });
  if (approved !== book) setBook(approved);

  const change = useCallback(
    (id: string, next: (design: Design, finished: boolean) => Design) =>
      setBook((previous) => ({
        ...previous,
        designs: updateById(previous.designs, id, (design) => next(design, designFinished(design, { tickets, runs }))),
      })),
    [tickets, runs],
  );

  const createIdea = useCallback(
    (input: NewIdea): string => {
      const next = addIdea(book, input, AT);
      setBook(next);
      return `design-${String(next.lastNumber)}`;
    },
    [book],
  );

  const actions = useMemo<Omit<DesignsStore, 'designs' | 'createIdea'>>(
    () => ({
      write: (id, version) => change(id, (design, finished) => writeDesign(design, { ...version, at: AT }, finished)),
      approveVersion: (id, version) => change(id, (design, finished) => approveDesign(design, version, AT, finished)),
      draftAnswer: (id, question, draft) => change(id, (design) => draftDesignAnswer(design, question, draft)),
      answerQuestions: (id) => change(id, (design, finished) => answerDesign(design, ruleOf(design.projectId).approver, AT, finished)),
    }),
    [change, ruleOf],
  );

  const store = useMemo<DesignsStore>(() => ({ designs: book.designs, createIdea, ...actions }), [book.designs, createIdea, actions]);
  return { store };
}
