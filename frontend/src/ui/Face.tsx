import { emojiDrawing } from './emojiDrawing';

const FACES = { agent: '🤖', human: '🦄' } as const;

export function Face({ of, size }: { of: keyof typeof FACES; size: number }) {
  return <img src={emojiDrawing(FACES[of])} alt="" width={size} height={size} />;
}
