import { createElement, type ReactElement } from 'react';
import { sharpenIcon, type IconPart } from './sharpIcon';

const sharpIcons = new Map<string, ReturnType<typeof sharpenIcon>>();

function sharpOf(parts: readonly IconPart[]) {
  const name = JSON.stringify(parts);
  const known = sharpIcons.get(name);
  if (known) return known;
  const sharp = sharpenIcon(parts);
  sharpIcons.set(name, sharp);
  return sharp;
}

const draw = (parts: readonly IconPart[]) => parts.map(([tag, attributes]) => createElement(tag, attributes));

export function bothIconShapes(parts: readonly IconPart[]): ReactElement[] {
  const { parts: sharp, transform } = sharpOf(parts);
  return [
    createElement('g', { key: 'soft', className: 'shape-soft' }, draw(parts)),
    createElement('g', { key: 'sharp', className: 'shape-sharp', transform }, draw(sharp)),
  ];
}
