import fc from 'fast-check';
import { expect, it } from 'vitest';
import { INITIAL_DESIGNS } from '@/mocks/designs';
import { answerDesign, draftDesignAnswer, leadApproval } from './designQuestions';
import { addIdea, approvalRefusal, openQuestions, waitsForYou, type Design } from './designs';
import { currentVersion, lastApproval, textOf } from './designText';

const AT = '2027-01-01 10:00';
const ASKING = INITIAL_DESIGNS.filter((design) => openQuestions(design, false).length > 0);

const round = fc.array(fc.constantFrom('', '  ', 'Yes', 'No,\nnot now'), { minLength: 2, maxLength: 2 });
const rounds = fc.array(round, { maxLength: 4 });
const anyAsking = fc.constantFrom(...ASKING);

function answerRound(design: Design, drafts: readonly string[]): Design {
  const drafted = openQuestions(design, false).reduce(
    (item, { question }, index) => draftDesignAnswer(item, question, drafts[index] ?? ''),
    design,
  );
  return answerDesign(drafted, 'auto', AT, false);
}

it('has at least one design with questions to try', () => {
  expect(ASKING).not.toHaveLength(0);
});

it('lets no lead approve a new idea in the middle of its discussion', () => {
  const idea = addIdea({ designs: [], lastNumber: 0 }, { title: 'New', projectId: 'nightdokk', storyId: 'st-new', text: '' }, AT);
  const design = idea.designs[0] as Design;
  const halfTold = {
    ...design,
    versions: [...design.versions, { ...(design.versions[0] as Design['versions'][number]), reason: 'Your answer about: Design' }],
  };
  const text = '## Goal\n\nFaster.\n\n## Design\n\nOne button.\n\n## Done when\n\n- It works.';
  const told = (full: string) => ({ ...halfTold, versions: halfTold.versions.map((version) => ({ ...version, text: full })) });

  for (const approver of ['auto', 'agents'] as const) {
    const by = { approver, lead: 'Lead' };
    expect(leadApproval(told(text), by, AT, false).approvals).toEqual([]);
    expect(waitsForYou(told(text), false)).toBe(false);
    expect(approvalRefusal(told(text), false)).toBe('Finish the discussion first.');
    expect(leadApproval(told(`${text}\n\n## Out of scope\n\n- Colors.`), by, AT, false).approvals).toHaveLength(1);
  }
});

it('never loses or doubles a question, and approves only after the last answer', () => {
  fc.assert(
    fc.property(anyAsking, rounds, (first, all) => {
      const asked = openQuestions(first, false).map(({ question }) => question);
      let design = first;
      for (const drafts of all) {
        design = answerRound(design, drafts);
        const open = openQuestions(design, false).map(({ question }) => question);
        const answered = (design.answers ?? []).map(({ question }) => question);
        expect([...open, ...answered].sort()).toEqual([...asked].sort());
        for (const question of answered) expect(textOf(design)).toContain(question);
        if (open.length > 0) {
          expect(design.approvals).toEqual(first.approvals);
          expect(waitsForYou(design, false)).toBe(true);
        } else if (answered.length > 0) {
          expect(lastApproval(design)?.version).toBe(currentVersion(design));
          expect(waitsForYou(design, false)).toBe(false);
        }
      }
    }),
  );
});
