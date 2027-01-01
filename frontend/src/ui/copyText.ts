export async function copyText(text: string): Promise<boolean> {
  const clipboard = navigator.clipboard as Clipboard | undefined;
  if (clipboard === undefined) return copyBySelection(text);
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return copyBySelection(text);
  }
}

function copyBySelection(text: string): boolean {
  const selection = window.getSelection();
  if (selection === null) return false;
  const before = Array.from({ length: selection.rangeCount }, (_, index) => selection.getRangeAt(index));
  const holder = document.createElement('span');
  holder.textContent = text;
  holder.className = 'fixed top-0 left-0 whitespace-pre opacity-0 select-text';
  document.body.append(holder);
  const range = document.createRange();
  range.selectNodeContents(holder);
  selection.removeAllRanges();
  selection.addRange(range);
  let handed = false;
  const hand = (event: ClipboardEvent) => {
    if (event.clipboardData === null) return;
    event.clipboardData.setData('text/plain', text);
    event.preventDefault();
    handed = true;
  };
  document.addEventListener('copy', hand, true);
  try {
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- the only copy a browser allows without HTTPS
    return document.execCommand('copy') && handed;
  } catch {
    return false;
  } finally {
    document.removeEventListener('copy', hand, true);
    holder.remove();
    selection.removeAllRanges();
    for (const earlier of before) selection.addRange(earlier);
  }
}
