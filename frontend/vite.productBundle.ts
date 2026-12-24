import type { Plugin } from 'vite';

const NOT_FOR_THE_PRODUCT = /\/src\/(prototype|mocks|gallery)\//;

export function productBundleHasNoPrototype(): Plugin {
  return {
    name: 'product-bundle',
    apply: 'build',
    generateBundle(_, bundle) {
      const chunks = Object.values(bundle).filter((output) => output.type === 'chunk');
      const entry = chunks.find((chunk) => chunk.isEntry && chunk.name === 'app');
      if (!entry) this.error('The build has no product entry named app');
      const queue = [entry.fileName];
      const seen = new Set(queue);
      const found: string[] = [];
      for (const fileName of queue) {
        const chunk = chunks.find((item) => item.fileName === fileName);
        if (!chunk) continue;
        found.push(...chunk.moduleIds.filter((id) => NOT_FOR_THE_PRODUCT.test(id)));
        for (const next of [...chunk.imports, ...chunk.dynamicImports]) {
          if (!seen.has(next)) queue.push(next);
          seen.add(next);
        }
      }
      if (found.length > 0) this.error(`The product bundle holds:\n${found.join('\n')}`);
    },
  };
}
