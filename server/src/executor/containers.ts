import type { ContainerPort } from '../core/executor.ts';
import type { Ask } from './ask.ts';
import { readLines } from './logLines.ts';

export const containers = (ask: Ask, askAlways: Ask): ContainerPort => ({
  create: async (order) => (await ask('container.create', { ...order, command: [...order.command], hosts: [...order.hosts] })).container,
  start: async (container) => {
    await ask('container.start', { container });
  },
  stop: async (container) => {
    await ask('container.stop', { container });
  },
  remove: async (container) => {
    await ask('container.remove', { container });
  },
  discard: async (container) => {
    await ask('container.discard', { container });
  },
  releaseNetwork: async (container) => (await ask('container.release_network', { container })).blocked,
  removeAbandonedNetworks: async () => {
    await ask('network.remove_abandoned', {});
  },
  inspect: (container) => ask('container.inspect', { container }),
  list: async () => (await ask('container.list', {})).containers,
  ceiling: () => askAlways('container.ceiling', {}),
  readLines: readLines(ask),
  load: async () => (await ask('container.load', {})).readings,
});
