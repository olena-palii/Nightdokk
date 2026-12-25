import { needsLook } from '@/domain/skillExpectation';
import { DefinitionLink } from '@/features/definition-link/DefinitionLink';
import { Badge } from '@/ui';
import { useSkillChecks } from './useSkillChecks';

export function SkillAlert({ name }: { name: string }) {
  const count = useSkillChecks(name).filter(needsLook).length;
  if (count === 0) return null;
  return (
    <Badge tone="attention">
      <DefinitionLink name={name} label={`${String(count)} to check`} understated />
    </Badge>
  );
}
