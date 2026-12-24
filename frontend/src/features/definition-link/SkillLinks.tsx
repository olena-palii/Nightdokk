import { DefinitionLink } from './DefinitionLink';

export function SkillLinks({ skills, empty, className = '' }: { skills: readonly string[]; empty: string; className?: string }) {
  return (
    <div className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 ${className}`.trim()}>
      <span className="text-text-muted">Skills:</span>
      {skills.length > 0 ? (
        skills.map((name) => <DefinitionLink key={name} name={name} />)
      ) : (
        <span className="text-text-faint">{empty}</span>
      )}
    </div>
  );
}
