import type { KnowledgeNote } from '@/domain/types';
import { noteTags, sectionOf } from '@/domain/vault';
import { firstReply, mentions, readPrompt, type ReplyRule } from '@/features/manager-chat/replyRules';
import { KNOWLEDGE_MANAGER_ROLE, describeRole } from './role';

export interface KnowledgeContext {
  note: KnowledgeNote | null;
  notes: readonly KnowledgeNote[];
}

const link = (note: KnowledgeNote) => `[[${note.title}]]`;
const plain = (text: string) => text.toLowerCase().replace(/-/g, ' ');
const words = (note: KnowledgeNote) => plain(`${note.title}\n${note.body}`);

export function keyPoints(note: Pick<KnowledgeNote, 'body'>): string[] {
  const items = note.body
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^([-*]|\d+\.)\s/.test(line));
  if (items.length > 0) return items.map((line) => line.replace(/^([-*]|\d+\.)\s+/, ''));
  return note.body
    .replace(/^#.*$/gm, '')
    .split(/(?<=\.)\s+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 3);
}

function related(note: KnowledgeNote, notes: readonly KnowledgeNote[]): KnowledgeNote[] {
  const tags = new Set(noteTags(note.properties));
  const text = words(note);
  return notes.filter(
    (other) =>
      other.id !== note.id &&
      (noteTags(other.properties).some((tag) => tags.has(tag)) ||
        (sectionOf(other.path) === 'Dictionary' && text.includes(plain(other.title)))),
  );
}

function knownTags(note: KnowledgeNote, notes: readonly KnowledgeNote[]): string[] {
  const own = new Set(noteTags(note.properties));
  const text = words(note);
  const all = new Set(notes.flatMap((other) => noteTags(other.properties)));
  return [...all].filter((tag) => !own.has(tag) && text.includes(plain(tag)));
}

const RULES: readonly ReplyRule<KnowledgeContext>[] = [
  (prompt) => (mentions(prompt, 'what can you do', 'role', 'help') ? describeRole(KNOWLEDGE_MANAGER_ROLE) : null),
  (prompt, { note }) => {
    if (!note || !mentions(prompt, 'summar', 'key point')) return null;
    const points = keyPoints(note);
    if (points.length === 0) return `**${note.title}** has no text yet. Open it in Obsidian and paste what you clipped.`;
    return `Key points of **${note.title}**:\n\n${points.map((point) => `- ${point}`).join('\n')}\n\nShall I write them under \`## Key points\`? Say **yes** to confirm.`;
  },
  (prompt, { note, notes }) => {
    if (!note || !mentions(prompt, 'link', 'related')) return null;
    const found = related(note, notes);
    if (found.length === 0) return `I found no note that shares a tag or a Dictionary term with **${note.title}**.`;
    return `Links for **${note.title}**:\n\n${found.map((other) => `- ${link(other)} · ${sectionOf(other.path) ?? 'vault'}`).join('\n')}\n\nI add them only when you confirm.`;
  },
  (prompt, { note, notes }) => {
    if (!note || !mentions(prompt, 'tag')) return null;
    const tags = knownTags(note, notes);
    if (tags.length === 0) return `No tag you already use fits **${note.title}** better than the ones it has.`;
    return `Tags you already use that fit **${note.title}**: ${tags.map((tag) => `\`${tag}\``).join(', ')}. Confirm and I add them to its properties.`;
  },
  (prompt) => {
    const term = /dictionary:\s*(.+)/i.exec(prompt.text)?.[1]?.trim();
    if (!term) return null;
    const slug = term
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return `Draft for \`Dictionary/${slug}.md\`:\n\n**${term}**: what it means, in one or two sentences, and a link to where you met it.\n\nSay **yes** and I create it with \`tags: [ai-terms]\`.`;
  },
];

export function knowledgeReply(prompt: string, context: KnowledgeContext): string {
  return firstReply(readPrompt(prompt), context, RULES, ({ note }) =>
    note
      ? `Ask me to summarize **${note.title}**, suggest links or tags, or type \`dictionary: term\` for a new entry.`
      : 'The vault is empty. Create a note, or clip something into Discovery.',
  );
}
