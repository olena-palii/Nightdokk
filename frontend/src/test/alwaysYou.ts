import { LEAD_PROFILES } from '@/mocks/leadProfiles';

export const ALWAYS_YOU = LEAD_PROFILES.map((profile) => ({ ...profile, approver: 'you' as const }));
