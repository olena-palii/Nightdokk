import { argv, env } from 'node:process';
import { serve } from '../start/serve.ts';

const [, , code = '', ...args] = argv;
await serve(args, env, code, { homeAddress: () => Promise.resolve('127.0.0.1'), usualPort: 0 });
