export function obsidianOpenUrl(vault: string, file?: string): string {
  const base = `obsidian://open?vault=${encodeURIComponent(vault)}`;
  return file === undefined ? base : `${base}&file=${encodeURIComponent(file)}`;
}
