import { expect, it, vi } from 'vitest';
import { NodeUnavailableError } from '../core/errors.ts';
import { HomeProject } from './homeProject.ts';

const aHome = (registerHome: (home: string) => Promise<void>) => {
  const log = { info: vi.fn(), warning: vi.fn(), error: vi.fn() };
  return { log, job: new HomeProject({ projects: { registerHome }, home: '/home', log }) };
};

it('tries again until the node answers', async () => {
  const register = vi.fn<(home: string) => Promise<void>>().mockRejectedValueOnce(new NodeUnavailableError()).mockResolvedValue();
  const { job, log } = aHome(register);
  await job.run(new AbortController().signal);
  expect(register.mock.calls).toEqual([['/home'], ['/home']]);
  expect(log.error).not.toHaveBeenCalled();
});

it('reports any other failure once and goes on without the project', async () => {
  const register = vi.fn(() => Promise.reject(new Error('the disk is full')));
  const { job, log } = aHome(register);
  await job.run(new AbortController().signal);
  expect(register).toHaveBeenCalledTimes(1);
  expect(log.error).toHaveBeenCalledTimes(1);
});

it('ends while the node is gone when Nightdokk stops', async () => {
  const stopping = new AbortController();
  const { job } = aHome(() => Promise.reject(new NodeUnavailableError()));
  const running = job.run(stopping.signal);
  await new Promise(setImmediate);
  stopping.abort();
  await running;
});
