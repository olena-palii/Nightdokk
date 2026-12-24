import { useEffect, useRef } from 'react';
import { agentsRoute, formatRoute, type PrototypeRoute } from '@/domain/route';

const OLD_ATTENTION_ADDRESS = /^#\/(requests|ready)(\/|$)/;

export function useStartPage(route: PrototypeRoute, requests: number, replace: (route: PrototypeRoute) => void) {
  const decided = useRef(false);
  useEffect(() => {
    if (decided.current) return;
    decided.current = true;
    const hash = window.location.hash;
    if (hash === '' || hash === '#' || hash === '#/') replace(requests > 0 ? route : agentsRoute('orchestrators'));
    else if (OLD_ATTENTION_ADDRESS.test(hash) && formatRoute(route) !== hash) replace(route);
  }, [route, requests, replace]);
}
