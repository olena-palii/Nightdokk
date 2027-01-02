export type Follow =
  | { kind: 'run'; runId: string }
  | { kind: 'ticket'; key: string }
  | { kind: 'manager'; managerId: string }
  | { kind: 'board'; boardId: string }
  | { kind: 'time'; when: string; note: string };

export function followKey(follow: Follow): string {
  switch (follow.kind) {
    case 'run':
      return follow.runId;
    case 'ticket':
      return follow.key;
    case 'manager':
      return follow.managerId;
    case 'board':
      return follow.boardId;
    case 'time':
      return `${follow.when}: ${follow.note}`;
  }
}

export function unfollow(follows: readonly Follow[], key: string): Follow[] {
  return follows.filter((follow) => followKey(follow) !== key);
}
