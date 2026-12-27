const ANSWER_MS = 8_000;

const entries = (page: Document) =>
  Array.from(page.querySelectorAll('script[src]'), (script) => script.getAttribute('src') ?? '').filter((src) =>
    src.startsWith('/assets/'),
  );

export async function servedPageIsNewer(): Promise<boolean> {
  const response = await fetch('/', { cache: 'no-store', signal: AbortSignal.timeout(ANSWER_MS) });
  if (!response.ok) throw new Error(`The page is unavailable (HTTP ${String(response.status)})`);
  const served = entries(new DOMParser().parseFromString(await response.text(), 'text/html'));
  return served.length > 0 && served.join() !== entries(document).join();
}

export function reloadPage() {
  window.location.reload();
}
