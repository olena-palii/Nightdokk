import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

const LIBRARY_ICON = /[\\/]lucide-react[\\/]dist[\\/]esm[\\/]Icon\.mjs$/;
const DRAWS_PARTS = '...builtIconNode.map(([tag, attrs]) => createElement(tag, attrs))';
const SHAPES = fileURLToPath(new URL('./src/ui/bothIconShapes.ts', import.meta.url));

export function withBothShapes(code: string): string {
  if (!code.includes(DRAWS_PARTS)) {
    throw new Error('lucide-react draws its icons in a new way: update vite.sharpIcons.ts, or the themes lose their sharp icons');
  }
  return `import { bothIconShapes } from ${JSON.stringify(SHAPES)};\n${code.replace(DRAWS_PARTS, '...bothIconShapes(builtIconNode)')}`;
}

export function sharpLibraryIcons(): Plugin {
  return {
    name: 'sharp-library-icons',
    config: () => ({
      optimizeDeps: {
        esbuildOptions: {
          plugins: [
            {
              name: 'sharp-library-icons',
              setup: (build) => {
                build.onLoad({ filter: LIBRARY_ICON }, () => ({
                  contents: withBothShapes(readFileSync('node_modules/lucide-react/dist/esm/Icon.mjs', 'utf8')),
                  loader: 'js',
                }));
              },
            },
          ],
        },
      },
    }),
    transform: (code, id) => (LIBRARY_ICON.test(id) ? { code: withBothShapes(code), map: null } : null),
  };
}
