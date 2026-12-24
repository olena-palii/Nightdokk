import { icons } from 'lucide-react';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { SessionState } from '@/api/types';
import { INITIAL_PROJECTS } from '@/mocks/mockData';
import type { ThemePaletteId } from '@/styles/theme';
import type { StageBoxState as UiStageBoxState, StageTrackItem, StatusTone as UiStatusTone } from '@/ui';
import type { StatusTone } from './format';
import type { StageBox, StageBoxState } from './stages';
import type { ListedState } from './orchestratorRuns';
import type { PaletteId } from './types';

describe('domain types match the parts that show them', () => {
  it('uses the same tones, stage states, palettes and session states', () => {
    expectTypeOf<StatusTone>().toEqualTypeOf<UiStatusTone>();
    expectTypeOf<StageBoxState>().toEqualTypeOf<UiStageBoxState>();
    expectTypeOf<StageBox>().toExtend<StageTrackItem>();
    expectTypeOf<PaletteId>().toEqualTypeOf<ThemePaletteId>();
    expectTypeOf<ListedState>().toEqualTypeOf<SessionState>();
  });

  it('names only icons that exist', () => {
    for (const project of INITIAL_PROJECTS) expect(Object.keys(icons)).toContain(project.icon);
  });
});
