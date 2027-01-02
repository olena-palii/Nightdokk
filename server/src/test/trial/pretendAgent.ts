const SOURCE = `
import resource, signal, sys, time
lines, seconds, size, code, stubborn, at_once = (int(each) for each in sys.argv[1:7])
resource.setrlimit(resource.RLIMIT_AS, (128 * 1024 * 1024,) * 2)
signal.signal(signal.SIGTERM, signal.SIG_IGN if stubborn else lambda *_: sys.exit(143))
began = time.monotonic()
for number in range(1, lines + 1):
    print(number, "x" * size, flush=True)
    if number % at_once == 0:
        time.sleep(max(0, began + seconds * number / lines - time.monotonic()))
with open("/workspace/result", "w") as result:
    print(lines, file=result)
if sys.argv[7]:
    print(sys.argv[7], flush=True)
sys.exit(code)
`;

export interface Work {
  lines: number;
  seconds: number;
  size: number;
  exitCode: number;
  isStubborn?: boolean;
  atOnce?: number;
  lastWords?: string;
}

export const commandOf = ({ lines, seconds, size, exitCode, isStubborn = false, atOnce = 1, lastWords = '' }: Work): string[] => [
  ...['python3', '-I', '-c', SOURCE],
  ...[lines, seconds, size, exitCode, Number(isStubborn), atOnce].map(String),
  lastWords,
];

export const lineOf = (number: number, { size }: Work): string => `${String(number)} ${'x'.repeat(size)}\n`;

export const numberIn = (line: string): number => Number(/^(\d+) x*\n$/.exec(line)?.[1] ?? Number.NaN);
