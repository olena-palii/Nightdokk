import { MODEL_BLOCKS } from '@/domain/models';
import { BlockCard } from './BlockCard';
import { ReplacementsCard } from './ReplacementsCard';
import { SameAiNote } from './SameAiNote';

export function ModelsPanel() {
  return (
    <div className="space-y-4">
      {MODEL_BLOCKS.map((block) => (
        <BlockCard key={block} block={block} />
      ))}
      <SameAiNote />
      <ReplacementsCard />
    </div>
  );
}
