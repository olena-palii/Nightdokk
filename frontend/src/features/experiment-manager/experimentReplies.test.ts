import { describe, expect, it, vi } from 'vitest';
import type { ExperimentRecord } from '@/domain/types';
import { experimentReply } from './experimentReplies';

const experiment: Required<ExperimentRecord> = {
  id: 'exp-7',
  title: 'Old title',
  category: 'skill',
  status: 'success',
  startAt: '2026-07-01T10:00',
  endAt: '2026-07-09T18:00',
  projectIds: ['project-a'],
  agentTags: ['reviewer'],
  issueTags: ['sqlite-lock'],
  focusMetrics: ['issue:sqlite-lock', 'errors'],
  notes: 'Keep an eye on the queue',
};

describe('renaming an experiment in the manager chat', () => {
  it('changes only the title', () => {
    const updateExperiment = vi.fn();

    experimentReply('rename experiment: New title', {
      reportExperiment: null,
      visibleExperiments: [experiment],
      issues: [],
      selectedProjectIds: [],
      addExperiment: vi.fn(),
      updateExperiment,
    });

    const { id, ...fields } = experiment;
    expect(updateExperiment).toHaveBeenCalledExactlyOnceWith(id, { ...fields, title: 'New title' });
  });
});
