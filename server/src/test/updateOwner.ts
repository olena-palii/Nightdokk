import { argv, execPath, exit } from 'node:process';
import { NodeUpdateCommand } from '../executor/updateCommand.ts';

const problem = await new NodeUpdateCommand({ node: execPath, code: argv[2] ?? '' }).start('a'.repeat(40));
exit(problem === null ? 0 : 1);
