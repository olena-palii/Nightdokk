import { useState } from 'react';
import { Section } from '@/gallery/chrome';
import { FilterChips } from '@/ui';

export function FilterChipsSection() {
  const [only, setOnly] = useState<'decision' | 'blocker' | 'proof' | null>('blocker');
  return (
    <Section title="Filter by kind">
      <FilterChips
        only={only}
        onChange={setOnly}
        options={[
          { id: 'decision', label: 'Decision', tone: 'attention' },
          { id: 'blocker', label: 'Blocker', tone: 'danger' },
          { id: 'proof', label: 'Proof', tone: 'done' },
        ]}
      />
    </Section>
  );
}
