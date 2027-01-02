import { Artifact } from '../core/artifact.ts';
import { checkAttachmentName } from '../core/attachments.ts';
import type { Executors } from '../core/executor.ts';
import { newId } from '../core/ids.ts';
import type { Log } from '../core/log.ts';
import { create } from '../core/model.ts';
import type { ClockPort } from '../core/providers.ts';
import type { Session } from '../core/session.ts';
import type { ReplyFile } from './sessions.ts';

interface UploadParts {
  readonly executors: Executors;
  readonly clock: ClockPort;
  readonly log: Log;
}

export const pathForTheAgent = ({ relative_path }: Artifact): string => `/artifacts/${relative_path}`;

export class ReplyUploads {
  readonly #parts: UploadParts;

  constructor(parts: UploadParts) {
    this.#parts = parts;
  }

  async write(session: Session, uploads: readonly ReplyFile[], save: (artifacts: readonly Artifact[]) => void): Promise<Artifact[]> {
    for (const { name } of uploads) checkAttachmentName(name);
    const { files } = this.#parts.executors.of(session.node_id);
    const artifacts: Artifact[] = [];
    try {
      for (const upload of uploads) {
        const artifact = this.#artifactOf(session, upload);
        artifacts.push(artifact);
        await files.writeAttachment({ session: session.id, name: artifact.relative_path, content: upload.content });
      }
      save(artifacts);
    } catch (error) {
      await this.#remove(session, artifacts);
      throw error;
    }
    return artifacts;
  }

  #artifactOf({ id: session_id }: Session, { name, mime_type, content }: ReplyFile): Artifact {
    const id = newId();
    return create(Artifact, {
      id,
      session_id,
      direction: 'user_input',
      relative_path: `${id}-${name}`,
      mime_type,
      size_bytes: content.byteLength,
      created_at: this.#parts.clock.now(),
    });
  }

  async #remove({ id, node_id }: Session, artifacts: readonly Artifact[]): Promise<void> {
    const { files } = this.#parts.executors.of(node_id);
    for (const { relative_path } of artifacts) {
      try {
        await files.removeAttachment(id, relative_path);
      } catch (error) {
        this.#parts.log.error(`An attachment of a failed reply to session ${id} stays`, error);
      }
    }
  }
}
