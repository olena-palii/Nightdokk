import { InvalidValueError } from './errors.ts';

export function checkAttachmentName(name: string): void {
  if (name.includes('/') || ['', '.', '..'].includes(name)) throw new InvalidValueError('Upload name must be a filename');
}
