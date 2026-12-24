export const MAX_FILES = 10;
export const MAX_FILE_MB = 20;

export function addAttachments(current: readonly File[], incoming: readonly File[]): { files: File[]; problem: string | null } {
  const tooLarge = incoming.filter((file) => file.size > MAX_FILE_MB * 1024 * 1024);
  const fitting = incoming.filter((file) => !tooLarge.includes(file));
  const room = Math.max(0, MAX_FILES - current.length);
  const added = fitting.slice(0, room);
  const problems = [
    ...tooLarge.map((file) => `${file.name} is larger than ${String(MAX_FILE_MB)} MB.`),
    ...(fitting.length > room ? [`A message takes at most ${String(MAX_FILES)} files.`] : []),
  ];
  return { files: [...current, ...added], problem: problems.length > 0 ? problems.join(' ') : null };
}
