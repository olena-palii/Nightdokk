export interface Prompt {
  text: string;
  lower: string;
}

export type ReplyRule<Context> = (prompt: Prompt, context: Context) => string | null;

export function readPrompt(prompt: string): Prompt {
  const text = prompt.trim();
  return { text, lower: text.toLowerCase() };
}

export function mentions(prompt: Prompt, ...words: readonly string[]): boolean {
  return words.some((word) => prompt.lower.includes(word));
}

export function firstReply<Context>(
  prompt: Prompt,
  context: Context,
  rules: readonly ReplyRule<Context>[],
  fallback: (context: Context) => string,
): string {
  for (const rule of rules) {
    const reply = rule(prompt, context);
    if (reply !== null) return reply;
  }
  return fallback(context);
}
