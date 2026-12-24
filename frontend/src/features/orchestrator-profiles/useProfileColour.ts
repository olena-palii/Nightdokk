import { useProfilesStore } from '@/store/profiles';

const SERIES = [6, 8, 5, 7, 4, 2, 3, 1] as const;

export function useProfileColour(): (name: string) => string {
  const { savedNames } = useProfilesStore();
  return (name) => {
    const place = savedNames.indexOf(name);
    if (place < 0) throw new Error(`Unknown orchestrator profile ${name}`);
    return `var(--color-viz-${String(SERIES[place % SERIES.length])})`;
  };
}
