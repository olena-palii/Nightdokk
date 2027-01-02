import { PassThrough } from 'node:stream';
import { Connection } from '../executor/connection.ts';
import type { components } from '../executor/messages.ts';
import type { StartedExecutor } from '../executor/startExecutor.ts';
import { lineSplitter } from '../executor/lineSplitter.ts';

interface PretendExecutor extends StartedExecutor {
  folders: Map<string, string>;
  asked: string[];
  end: () => void;
}

export function pretendExecutor(node: string, answers: () => Promise<unknown> = () => Promise.resolve()): PretendExecutor {
  const [input, output] = [new PassThrough(), new PassThrough()];
  const connection = new Connection(input, output);
  const folders = new Map<string, string>();
  const asked: string[] = [];
  const send = (message: object): void => {
    if (input.writable)
      input.write(`${JSON.stringify(message)}
`);
  };
  const answer = async ({ id, method, params }: components['schemas']['RequestMessage']): Promise<void> => {
    asked.push(method);
    await answers();
    if (method === 'project.set_folder') folders.set(String(params.project), String(params.folder));
    send({ id, result: method === 'project.set_folder' ? {} : { exists: true, readable: true } });
  };
  output.on(
    'data',
    lineSplitter(10 ** 6, (line) => void answer(JSON.parse(line) as components['schemas']['RequestMessage'])),
  );
  send({ hello: { protocol: 6, node } });
  const end = (): void => connection.end(new Error('The executor has ended'));
  const stop = (): Promise<void> => {
    end();
    return Promise.resolve();
  };
  return { connection, pid: undefined, stop, folders, asked, end };
}
