import { networkInterfaces } from 'node:os';
import { expect, it } from 'vitest';
import { homeAddress, requireHome } from './homeAddress.ts';

it.each(['10.0.0.1', '10.255.255.254', '172.16.0.1', '172.31.255.254', '192.168.1.20'])('a home network has the address %s', (address) => {
  expect(requireHome(address)).toBe(address);
});

it.each(['11.0.0.1', '172.15.0.1', '172.32.0.1', '192.167.1.1', '192.169.1.1', '127.0.0.1', '100.64.0.1', '8.8.8.8'])(
  'an address elsewhere is refused: %s',
  (address) => {
    expect(() => requireHome(address)).toThrow(`${address} is not an address of a home network`);
  },
);

it('the address is the one that this computer uses to reach others', async () => {
  await expect(homeAddress('127.0.0.1')).rejects.toThrow('127.0.0.1 is not an address of a home network');
  const own = Object.values(networkInterfaces()).flatMap((addresses) => (addresses ?? []).map(({ address }) => address));
  const found = await homeAddress().catch((error: unknown) => error as Error);
  if (found instanceof Error) expect(found.message).toMatch(/is not an address of a home network|is not connected to a network/);
  else expect(own).toContain(found);
});

it('without a way to others the reason is given', async () => {
  await expect(homeAddress('::1')).rejects.toThrow('This computer is not connected to a network');
});
