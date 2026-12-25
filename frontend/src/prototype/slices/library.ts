import { useMemo, useState } from 'react';
import type { SkillExpectations } from '@/domain/skillExpectation';
import { AGENT_SKILLS, DEFINITION_SCOPES, SKILL_EXPECTATIONS } from '@/mocks/definitionWiring';
import { areasOfRun, PROJECT_AREAS } from '@/mocks/projectAreas';
import type { LibraryStore } from '@/store/library';

export function useMockLibrary() {
  const [skillExpectations, setSkillExpectations] = useState<SkillExpectations>(SKILL_EXPECTATIONS);
  const store = useMemo<LibraryStore>(
    () => ({
      definitionScopes: DEFINITION_SCOPES,
      agentSkills: AGENT_SKILLS,
      projectAreas: PROJECT_AREAS,
      areasOf: areasOfRun,
      skillExpectations,
      setSkillExpectation: (skill, expectation) =>
        setSkillExpectations((current) => {
          const others = Object.fromEntries(Object.entries(current).filter(([name]) => name !== skill));
          return expectation ? { ...others, [skill]: expectation } : others;
        }),
    }),
    [skillExpectations],
  );
  return { store };
}
