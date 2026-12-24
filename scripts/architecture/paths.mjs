export function pathPattern(owned) {
  const parts = owned.split('/');
  const source = parts
    .map((part, index) => {
      if (part === '**') return '(?:[^/]+/)*';
      const name = part.replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '[^/]*');
      return index < parts.length - 1 ? `${name}/` : name;
    })
    .join('');
  return new RegExp(`^${source}(?:/.*)?$`);
}

export function specificity(owned) {
  return (owned.includes('**') ? 10_000 : 0) + owned.replaceAll('*', '').length;
}

export function elementOf(relativePath, elementPaths) {
  const file = relativePath.replaceAll('\\', '/');
  let best;
  for (const [element, paths] of Object.entries(elementPaths)) {
    for (const owned of paths) {
      const score = specificity(owned);
      if (pathPattern(owned).test(file) && (!best || score > best.score)) best = { element, score };
    }
  }
  return best?.element;
}

export const isWithin = (element, ancestor) => element === ancestor || element.startsWith(`${ancestor}.`);
