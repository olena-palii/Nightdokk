import { Buffer } from 'node:buffer';
import type { SessionFilesPort } from '../core/executor.ts';
import type { Ask } from './ask.ts';

const PIECE_BYTES = 1024 * 1024;

export const sessionFiles = (ask: Ask): SessionFilesPort => ({
  createFolders: async (session) => {
    await ask('files.create_folders', { session });
  },
  copyArtifacts: async (source, target) => {
    await ask('files.copy_artifacts', { source, target });
  },
  readArtifact: async ({ session, path, offset, size }) => {
    const piece = await ask('files.read_artifact', { session, path, offset, size });
    return { ...piece, content: Buffer.from(piece.content, 'base64') };
  },
  writeAttachment: async ({ session, name, content }) => {
    const whole = Buffer.from(content);
    let [offset, isLast] = [0, false];
    while (!isLast) {
      const piece = whole.subarray(offset, offset + PIECE_BYTES);
      isLast = offset + piece.length >= whole.length;
      await ask('files.write_attachment', { session, name, offset, content: piece.toString('base64'), is_last: isLast });
      offset += piece.length;
    }
  },
  removeAttachment: async (session, name) => {
    await ask('files.remove_attachment', { session, name });
  },
  deleteArtifacts: async (session) => {
    await ask('files.delete_artifacts', { session });
  },
  startCheck: async (check) => {
    await ask('files.start_check', { check });
  },
  createCheckArtifacts: async (check) => {
    await ask('files.create_check_artifacts', { check });
  },
  deleteCheck: async (check) => {
    await ask('files.delete_check', { check });
  },
});
