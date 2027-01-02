import { InvalidValueError } from '../core/errors.ts';
import type { Session } from '../core/session.ts';
import { SessionArchivedError } from './stops.ts';

export class QuestionNotCurrentError extends InvalidValueError {
  override readonly name = 'QuestionNotCurrentError';
  constructor() {
    super('This question is no longer the current one');
  }
}

export function requireOpenQuestion(session: Session, question: number): void {
  if (session.archiving || session.archived_at !== null) throw new SessionArchivedError();
  if (session.state !== 'waiting_input') throw new InvalidValueError('The session is not waiting for input');
  if (session.question_id !== question) throw new QuestionNotCurrentError();
}
