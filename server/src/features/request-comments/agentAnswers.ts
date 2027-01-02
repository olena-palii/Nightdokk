import { Buffer } from 'node:buffer';
import { z } from 'zod';
import { ExecutorFailedError, NoSuchArtifactError } from '../../core/errors.ts';
import type { Executor } from '../../core/executor.ts';
import type { ForbiddenPhrases } from '../../core/forbidden.ts';
import { strip } from '../../core/lines.ts';
import { InvalidDataError, readJson } from '../../core/model.ts';
import { ANSWERS_FILE } from '../../core/requestComments.ts';
import type { SentComment } from './models.ts';

const ANSWERS_BYTES = 256_000;
const Answers = z.record(z.string(), z.string());

export type AnswerSources = Pick<Executor, 'files' | 'secrets'>;

async function writtenAnswers(files: AnswerSources['files'], session: string): Promise<z.infer<typeof Answers>> {
  try {
    const { content } = await files.readArtifact({ session, path: ANSWERS_FILE, offset: 0, size: ANSWERS_BYTES });
    return readJson(Answers, Buffer.from(content).toString('utf-8'));
  } catch (error) {
    const isNoAnswer = [NoSuchArtifactError, ExecutorFailedError, InvalidDataError].some((kind) => error instanceof kind);
    if (isNoAnswer) return {};
    throw error;
  }
}

export async function shownAnswer(
  { files, secrets }: AnswerSources,
  { session, key }: SentComment,
  phrases: () => Promise<ForbiddenPhrases>,
): Promise<string | null> {
  const text = (await writtenAnswers(files, session))[String(key)] ?? '';
  if (strip(text) === '') return null;
  const isForbidden = (await phrases()).mentions(text).length > 0;
  const leaks = await secrets.findInTexts([{ where: 'an answer', text, path: null }]);
  return isForbidden || leaks.length > 0 ? null : text;
}
