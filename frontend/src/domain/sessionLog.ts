export type LogEntry =
  | { kind: 'question' | 'answer'; id: number; at: string; text: string; files: readonly string[] }
  | { kind: 'tool'; id: number; name: string; times: number }
  | { kind: 'note'; id: number; at: string; text: string };
