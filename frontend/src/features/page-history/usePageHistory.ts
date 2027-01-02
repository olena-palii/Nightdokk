import { useCallback, useEffect, useRef, useState } from 'react';
import { newId } from '@/domain/newId';
import { currentAddress } from '@/domain/route';
import {
  firstPlace,
  keptPlaces,
  openedFrom,
  pageBefore,
  placeBefore,
  readPlace,
  replacedWith,
  type EarlierPlace,
  type Place,
  type TrailRules,
} from '@/domain/pageTrail';

export interface PageHistory {
  pages: readonly Place[];
  place: Place;
  navigate: (address: string) => void;
  replace: (address: string) => void;
  goBack: (otherwise: string) => void;
  leavePage: (otherwise: string) => void;
}

interface NavigationApi {
  currentEntry: { index: number } | null;
}

function store(place: Place): Place {
  window.history.replaceState(place, '', place.address || window.location.pathname + window.location.search);
  return place;
}

function startPlace(rules: TrailRules): Place {
  const stored = readPlace(window.history.state);
  const address = currentAddress(window.location.hash);
  return stored?.address === address && window.location.hash === address ? stored : store(firstPlace(address, rules));
}

function movedTo(from: Place, rules: TrailRules): Place {
  const stored = readPlace(window.history.state);
  const address = currentAddress(window.location.hash);
  if (stored?.address === address && window.location.hash === address) return stored;
  return store(address === from.address ? from : openedFrom(from, address, rules));
}

function browserRemembers(steps: number): boolean {
  const { navigation } = window as { navigation?: NavigationApi };
  return !navigation?.currentEntry || navigation.currentEntry.index >= steps;
}

function clickedAddress(event: MouseEvent): string | null {
  if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
  const href = event.target instanceof Element ? event.target.closest('a')?.getAttribute('href') : null;
  return href?.startsWith('#/') ? currentAddress(href) : null;
}

export function usePageHistory(kindOf: (address: string) => string): PageHistory {
  const [rules] = useState<TrailRules>(() => ({ kindOf, newPage: newId }));
  const [pages, setPages] = useState<readonly Place[]>(() => [startPlace(rules)]);
  const place = pages[pages.length - 1] as Place;
  const current = useRef(place);

  const show = useCallback((next: Place) => {
    if (next === current.current) return;
    current.current = next;
    setPages((open) =>
      keptPlaces(
        next,
        open.map(({ page }) => page),
      ),
    );
  }, []);

  const navigate = useCallback(
    (address: string) => {
      if (current.current.address === address) return;
      const next = openedFrom(current.current, address, rules);
      window.history.pushState(next, '', address);
      show(next);
    },
    [rules, show],
  );

  const replace = useCallback((address: string) => show(store(replacedWith(current.current, address, rules))), [rules, show]);

  const returnTo = useCallback(
    (earlier: EarlierPlace | null, otherwise: string) => {
      if (!earlier) replace(otherwise);
      else if (browserRemembers(earlier.steps)) window.history.go(-earlier.steps);
      else show(store(earlier.place));
    },
    [replace, show],
  );
  const goBack = useCallback((otherwise: string) => returnTo(placeBefore(current.current), otherwise), [returnTo]);
  const leavePage = useCallback((otherwise: string) => returnTo(pageBefore(current.current), otherwise), [returnTo]);

  useEffect(() => {
    const onMove = () => show(movedTo(current.current, rules));
    const onClick = (event: MouseEvent) => {
      const address = clickedAddress(event);
      if (address === null) return;
      event.preventDefault();
      navigate(address);
    };
    window.addEventListener('popstate', onMove);
    window.addEventListener('hashchange', onMove);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('popstate', onMove);
      window.removeEventListener('hashchange', onMove);
      document.removeEventListener('click', onClick, true);
    };
  }, [rules, show, navigate]);

  return { pages, place, navigate, replace, goBack, leavePage };
}
