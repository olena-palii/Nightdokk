import { once } from 'node:events';
import { createServer } from 'node:net';
import process from 'node:process';
import { expect, it, onTestFinished } from 'vitest';
import { LocalHost } from './localHost.ts';

const inNode = (script: string) => [process.execPath, '-e', script] as const;

it.each(['127.0.0.1', '::1'])('the host reports a listening port at %s', async (address) => {
  const host = new LocalHost();
  const server = createServer();
  server.listen(0, address);
  await once(server, 'listening');
  const { port } = server.address() as { port: number };
  expect(await host.isListening(port)).toBe(true);
  server.close();
  await once(server, 'close');
  expect(await host.isListening(port)).toBe(false);
});

it('a missing program is no error', async () => {
  const name = 'nightdokk-no-such-program';
  expect(await new LocalHost().run([name])).toEqual({ exitCode: 127, stdout: '', stderr: `${name} is not installed` });
});

it('both outputs are read to the end, with plain line ends', async () => {
  const script = "process.stdout.write('a\\r\\nb\\rc'); process.stderr.write('x'.repeat(1_000_000)); process.exitCode = 3;";
  const { exitCode, stdout, stderr } = await new LocalHost().run(inNode(script));
  expect([exitCode, stdout, stderr.length]).toEqual([3, 'a\nb\nc', 1_000_000]);
});

it('a program that a signal ends has the negative number of the signal', async () => {
  expect((await new LocalHost().run(inNode("process.kill(process.pid, 'SIGKILL')"))).exitCode).toBe(-9);
});

it('a program that does not answer is ended', async () => {
  const closed = createServer();
  closed.listen(0, '127.0.0.1');
  await once(closed, 'listening');
  onTestFinished(() => void closed.close());
  const { port } = closed.address() as { port: number };
  const connected = once(closed, 'connection').then(
    ([socket]: { on: (name: string, react: () => void) => unknown; resume: () => void }[]) => {
      const ended = new Promise<void>((resolve) => {
        socket?.on('error', () => undefined);
        socket?.on('close', () => resolve());
      });
      socket?.resume();
      return { ended };
    },
  );
  const running = new LocalHost(2000).run(['/bin/bash', '-c', `exec 3<>/dev/tcp/127.0.0.1/${String(port)}; read -r answer <&3`]);
  const { ended } = await connected;
  expect(await running).toEqual({ exitCode: 124, stdout: '', stderr: 'no answer in 2 seconds' });
  await ended;
});

it('the host refuses to run Git', async () => {
  await expect(new LocalHost().run(['/usr/bin/git', 'status'])).rejects.toThrow('Run git through the executor');
  expect((await new LocalHost().run(['git', '--version'])).exitCode).toBe(0);
});
