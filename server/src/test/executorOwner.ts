import { startExecutor } from '../executor/startExecutor.ts';
import { EXECUTOR_PROGRAM } from './executorProgram.ts';

const { connection } = await startExecutor(EXECUTOR_PROGRAM);
let isReported = false;
await connection.call(
  'executor.echo',
  { lines: ['still here'], repeat: 1_000_000_000 },
  {
    onLine: (line) => {
      if (!isReported) console.log(line);
      isReported = true;
    },
  },
);
