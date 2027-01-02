import { argv, env } from 'node:process';
import { serve } from '../start/serve.ts';

const [, , code = '', ...args] = argv;
await serve(args, env, code);
