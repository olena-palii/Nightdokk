export interface Visit {
  page: string;
  address: string;
}

export interface Place extends Visit {
  before: readonly Visit[];
}

export interface TrailRules {
  kindOf: (address: string) => string;
  newPage: () => string;
}

const KEPT_PAGES = 10;

function isVisit(value: unknown): value is Visit {
  return (
    typeof value === 'object' &&
    value !== null &&
    'page' in value &&
    typeof value.page === 'string' &&
    'address' in value &&
    typeof value.address === 'string'
  );
}

export function readPlace(stored: unknown): Place | null {
  if (!isVisit(stored) || !('before' in stored) || !Array.isArray(stored.before) || !stored.before.every(isVisit)) return null;
  return { page: stored.page, address: stored.address, before: stored.before };
}

export function firstPlace(address: string, { newPage }: TrailRules): Place {
  return { page: newPage(), address, before: [] };
}

function pageAfter(place: Visit, address: string, { kindOf, newPage }: TrailRules): string {
  return kindOf(place.address) === kindOf(address) ? place.page : newPage();
}

export function openedFrom(place: Place, address: string, rules: TrailRules): Place {
  return { page: pageAfter(place, address, rules), address, before: [...place.before, { page: place.page, address: place.address }] };
}

export function replacedWith(place: Place, address: string, rules: TrailRules): Place {
  return { page: pageAfter(place, address, rules), address, before: place.before };
}

function placeAt(place: Place, index: number): Place | null {
  const visit = place.before[index];
  return visit ? { ...visit, before: place.before.slice(0, index) } : null;
}

export interface EarlierPlace {
  steps: number;
  place: Place;
}

function lastVisit(place: Place, wanted: (visit: Visit) => boolean): EarlierPlace | null {
  let index = place.before.length - 1;
  for (let visit = place.before[index]; visit && !wanted(visit); visit = place.before[index]) index -= 1;
  const earlier = placeAt(place, index);
  return earlier && { steps: place.before.length - index, place: earlier };
}

export function placeBefore(place: Place): EarlierPlace | null {
  return lastVisit(place, ({ address }) => address !== place.address);
}

export function pageBefore(place: Place): EarlierPlace | null {
  return lastVisit(place, ({ page }) => page !== place.page);
}

export function keptPlaces(place: Place, open: readonly string[]): Place[] {
  const hidden = place.before.flatMap((visit, index) => {
    const isLast = visit.page !== (place.before[index + 1] ?? place).page;
    const earlier = isLast && open.includes(visit.page) ? placeAt(place, index) : null;
    return earlier ? [earlier] : [];
  });
  return [...hidden.slice(-KEPT_PAGES), place];
}
