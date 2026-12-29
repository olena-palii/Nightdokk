export interface ManagerRole {
  name: string;
  purpose: string;
  context: string;
  does: readonly string[];
  asksFirst: readonly string[];
  never: readonly string[];
}

export const KNOWLEDGE_MANAGER_ROLE: ManagerRole = {
  name: 'On the Knowledge page',
  purpose: 'Keeps your Obsidian vault connected: notes linked to each other, to Dictionary terms, and to your work.',
  context: 'The open note with its properties, the sections of the vault, and the tags you already use.',
  does: ['Summarizes a Discovery into key points', 'Finds related notes and Dictionary terms', 'Suggests tags you already use'],
  asksFirst: ['Writing anything into a note', 'Creating a Dictionary entry'],
  never: ['Deleting a note', 'Changing a property you wrote'],
};

export function describeRole(role: ManagerRole): string {
  const list = (items: readonly string[]) => items.map((item) => `- ${item}`).join('\n');
  return [
    `**${role.name}.** ${role.purpose}`,
    `**I see:** ${role.context}`,
    `**I do:**\n${list(role.does)}`,
    `**Only after you confirm:**\n${list(role.asksFirst)}`,
    `**Never:**\n${list(role.never)}`,
  ].join('\n\n');
}
