declare module 'node:fs' {
  export function readFileSync(path: string | URL, encoding: 'utf8'): string;
  export function existsSync(path: string | URL): boolean;
  export function readdirSync(path: string | URL): string[];
}

declare module 'node:path' {
  export function dirname(path: string): string;
  export function join(...paths: string[]): string;
}

declare module 'node:process' {
  export const env: Record<string, string | undefined>;
}

declare module 'node:url' {
  export function fileURLToPath(url: string | URL): string;
}
