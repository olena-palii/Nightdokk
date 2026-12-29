import { useMemo } from 'react';
import { formatRoute, pageKind, parentRoute, parseRoute, type PrototypeRoute } from '@/domain/route';
import { pageBefore, placeBefore, type Place } from '@/domain/pageTrail';
import { usePageHistory } from '@/features/page-history/usePageHistory';
import type { Navigation } from './ActivePage';

export interface OpenPage {
  id: string;
  route: PrototypeRoute;
  navigation: Navigation;
}

function cameFrom(place: Place): PrototypeRoute | null {
  const earlier = pageBefore(place);
  return earlier && parseRoute(earlier.place.address);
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
    const origin = cameFrom(open);
    return {
      id: open.page,
      route: parseRoute(open.address),
      navigation: {
        navigate,
        replace,
        backRoute,
        goBack: () => history.goBack(formatRoute(backRoute)),
        origin: origin && { route: origin, goBack: () => history.leavePage(formatRoute(origin)) },
      },
    };
  });
  return { route, navigate, replace, pages };
}
