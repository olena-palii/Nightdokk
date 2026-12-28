import { useMemo } from 'react';
import { formatRoute, pageKind, parentRoute, parseRoute, type PrototypeRoute } from '@/domain/route';
import { placeBefore, type Place } from '@/domain/pageTrail';
import { usePageHistory } from '@/features/page-history/usePageHistory';
import type { Navigation } from './ActivePage';

export interface OpenPage {
  id: string;
  route: PrototypeRoute;
  navigation: Navigation;
}

function backRouteOf(place: Place): PrototypeRoute {
  const earlier = placeBefore(place);
  return earlier ? parseRoute(earlier.place.address) : parentRoute(parseRoute(place.address));
}

export function useRoutes() {
  const history = usePageHistory(pageKind);
  const { place } = history;
  const route = useMemo(() => parseRoute(place.address), [place.address]);
  const navigate = (next: PrototypeRoute) => history.navigate(formatRoute(next));
  const replace = (next: PrototypeRoute) => history.replace(formatRoute(next));
  const pages = history.pages.map((open): OpenPage => {
    const backRoute = backRouteOf(open);
    return {
      id: open.page,
      route: parseRoute(open.address),
      navigation: { navigate, replace, backRoute, goBack: () => history.goBack(formatRoute(backRoute)) },
    };
  });
  return { route, navigate, replace, pages };
}
