import { createSocket } from 'node:dgram';
import { once } from 'node:events';
import { BlockList } from 'node:net';
import { ExpectedError } from '../../core/errors.ts';

const ELSEWHERE = '192.0.2.1';
const ANY_PORT = 9;

const HOME_NETWORKS = new BlockList();
HOME_NETWORKS.addSubnet('10.0.0.0', 8);
HOME_NETWORKS.addSubnet('172.16.0.0', 12);
HOME_NETWORKS.addSubnet('192.168.0.0', 16);

export class NoHomeNetworkError extends ExpectedError {
  override readonly name = 'NoHomeNetworkError';
}

export function requireHome(address: string): string {
  if (!HOME_NETWORKS.check(address)) throw new NoHomeNetworkError(`${address} is not an address of a home network`);
  return address;
}

export async function homeAddress(elsewhere = ELSEWHERE): Promise<string> {
  const probe = createSocket('udp4');
  try {
    const connected = once(probe, 'connect');
    probe.connect(ANY_PORT, elsewhere);
    await connected.catch((error: unknown) => {
      throw new NoHomeNetworkError('This computer is not connected to a network', { cause: error });
    });
    return requireHome(probe.address().address);
  } finally {
    probe.close();
  }
}
