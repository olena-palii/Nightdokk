import { useCallback, useEffect, useState } from 'react';
import { formatRoute, parentRoute, parseRoute, type PrototypeRoute } from '@/domain/route';
import { parseStoredList } from '@/domain/storedList';

const ROUTE_HISTORY_KEY = 'nightdokk:route-history';

function readRouteHistory(): string[] {
  return parseStoredList(sessionStorage.getItem(ROUTE_HISTORY_KEY), 'route history');
}

function writeRouteHistory(history: string[]): void {
  sessionStorage.setItem(ROUTE_HISTORY_KEY, JSON.stringify(history));
}

export function useHashRoute(): {
  route: PrototypeRoute;
  navigate: (route: PrototypeRoute) => void;
  replace: (route: PrototypeRoute) => void;
  backRoute: PrototypeRoute;
  goBack: () => void;
} {
  const [hash, setHash] = useState(() => window.location.hash);
  const [history, setHistory] = useState<string[]>(readRouteHistory);

  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  const route = parseRoute(hash);
  const current = formatRoute(route);
  let visited = history.length;
  while (visited > 0 && history[visited - 1] === current) visited -= 1;
  const lastHash = history[visited - 1];
  const backRoute = lastHash ? parseRoute(lastHash) : parentRoute(route);

  const navigate = useCallback(
    (nextRoute: PrototypeRoute) => {
      const next = formatRoute(nextRoute);
      if (next !== current) {
        setHistory((prev) => {
          const updated = [...prev, current];
          writeRouteHistory(updated);
          return updated;
        });
      }
      window.location.hash = next;
      setHash(next);
    },
    [current],
  );

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const link = event.target instanceof Element ? event.target.closest('a') : null;
      const href = link?.getAttribute('href');
      if (!href?.startsWith('#/')) return;
      event.preventDefault();
      navigate(parseRoute(href));
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [navigate]);

  const replace = useCallback((nextRoute: PrototypeRoute) => {
    const next = formatRoute(nextRoute);
    window.history.replaceState(null, '', next);
    setHash(next);
  }, []);

  const goBack = useCallback(() => {
    setHistory((prev) => {
      const updated = prev.slice(0, Math.max(visited - 1, 0));
      writeRouteHistory(updated);
      return updated;
    });
    const next = formatRoute(backRoute);
    window.location.hash = next;
    setHash(next);
  }, [backRoute, visited]);

  return { route, navigate, replace, backRoute, goBack };
}
