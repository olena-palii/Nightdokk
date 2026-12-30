import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { sharpLibraryIcons, withBothShapes } from './vite.sharpIcons';

const file = 'node_modules/lucide-react/dist/esm/Icon.mjs';

it('draws both shapes of every icon of the installed library', () => {
  const { code } = sharpLibraryIcons().transform(readFileSync(file, 'utf8'), `/app/${file}`);
  expect(code).toContain('...bothIconShapes(builtIconNode)');
});

it('stops the build when the library draws its icons in another way', () => {
  expect(() => withBothShapes('export default function Icon() {}')).toThrow('update vite.sharpIcons.ts');
});
