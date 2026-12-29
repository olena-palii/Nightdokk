import { diffCounts, lineDiff } from '@/domain/lineDiff';
import type { ProjectDoc } from '@/domain/projectDocs';
import { keyPoints } from '@/features/knowledge-manager/knowledgeReplies';
import { firstReply, mentions, readPrompt, type ReplyRule } from '@/features/manager-chat/replyRules';

export interface DocsContext {
  doc: ProjectDoc | null;
  docs: readonly ProjectDoc[];
  branch: string | null;
}

const STATES = { changed: 'changed', new: 'new', deleted: 'deleted' } as const;

function changeLine({ path, before, text, state }: ProjectDoc): string[] {
  if (state === 'same') return [];
  const { added, removed } = diffCounts(lineDiff(before, text));
  const counts = state === 'changed' ? `, ${String(added)} added and ${String(removed)} removed` : '';
  return [`- \`${path}\`: ${STATES[state]}${counts}`];
}

const RULES: readonly ReplyRule<DocsContext>[] = [
  (prompt, { docs, branch }) => {
    if (!mentions(prompt, 'what changed', 'differ')) return null;
    if (branch === null) return 'You are reading **main**. Choose a branch to see what its work changes in the documents.';
    const changes = docs.flatMap(changeLine);
    return changes.length > 0 ? `Changes on **${branch}**:\n\n${changes.join('\n')}` : `**${branch}** changes no documents.`;
  },
  (prompt, { doc }) => {
    const asked = /^change this document:\s*(.*)$/is.exec(prompt.text)?.[1]?.trim();
    if (asked === undefined || !doc) return null;
    if (!asked) return `Tell me what to change in \`${doc.path}\`.`;
    return `This is work for an agent: change \`${doc.path}\`, "${asked}". You get it back as a pull request, and you can read it here on its branch.`;
  },
  (prompt, { doc }) => {
    if (!doc || !mentions(prompt, 'summar', 'key point')) return null;
    const points = keyPoints({ body: doc.text || doc.before });
    return `**${doc.title}** in short:\n\n${points.map((point) => `- ${point}`).join('\n')}`;
  },
];

export function docsReply(prompt: string, context: DocsContext): string | null {
  return firstReply(readPrompt(prompt), context, RULES, () => '') || null;
}
