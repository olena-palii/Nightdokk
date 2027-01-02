import { readdirSync, writeFileSync } from 'node:fs';

export const namesIn = (folder: string): string[] => readdirSync(folder).sort();

export const putFileInPlaceOf = (folder: string): void => writeFileSync(folder, 'not a folder');
