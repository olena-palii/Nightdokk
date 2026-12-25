import type { SkillOutcome } from '@/domain/skillExpectation';
import type { StatusTone } from '@/ui';

export const OUTCOMES: Record<SkillOutcome, { label: string; tone: StatusTone }> = {
  forbidden: { label: 'Used, not expected', tone: 'danger' },
  missed: { label: 'Expected, not used', tone: 'attention' },
  suspicious: { label: 'Used, suspicious', tone: 'attention' },
  unavailable: { label: 'Agent does not have it', tone: 'limit' },
  as_expected: { label: 'As expected', tone: 'done' },
  unknown: { label: 'Cannot tell', tone: 'quiet' },
};
