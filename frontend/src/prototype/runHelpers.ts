import type { KnowledgeNote, ReportBlock, Run, RunReviewReport } from '@/domain/types';

export function demoReport(run: Run): RunReviewReport {
  const { criteria } = run.review;
  const verify = run.proof.verify;
  const blocks: ReportBlock[] = [];
  if (criteria.length) blocks.push({ kind: 'criteria' });
  if (verify?.checked.length) {
    blocks.push({ kind: 'text', title: 'Verified', body: verify.checked.join('\n') });
  }
  if (verify?.notChecked.length) {
    blocks.push({ kind: 'text', title: 'Still to check', body: verify.notChecked.join('\n') });
  }
  if (run.files.length) {
    blocks.push({ kind: 'text', title: 'Files changed', body: run.files.map((file) => file.path).join('\n') });
  }
  return {
    summary: run.commits.map((commit) => commit.message).join('\n') || run.title,
    criteria,
    blocks,
  };
}

export function settleMessages(run: Run, delivery: 'sent' | 'cancelled'): Run['stream'] {
  return run.stream.map((event) => (event.kind === 'message' && event.delivery === 'queued' ? { ...event, delivery } : event));
}

export const elapsedMinutes = (run: Run) => Math.floor(run.elapsedSec / 60);

export function uniqueNotePath(notes: readonly KnowledgeNote[], folder: string, name: string): string {
  const taken = new Set(notes.map((note) => note.path));
  let path = `${folder}/${name}.md`;
  for (let copy = 2; taken.has(path); copy += 1) path = `${folder}/${name}-${String(copy)}.md`;
  return path;
}
