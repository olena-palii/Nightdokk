import type { ProjectArea } from '@/domain/projectAreas';
import { Badge, type StatusTone } from '@/ui';

const AREA_TONES: Record<ProjectArea, StatusTone> = { docs: 'done', backend: 'attention', ui: 'run', data: 'review', infra: 'quiet' };

export function AreaLabels({ areas }: { areas: readonly ProjectArea[] }) {
  return areas.map((area) => (
    <Badge key={area} tone={AREA_TONES[area]} mark={false}>
      {area}
    </Badge>
  ));
}
