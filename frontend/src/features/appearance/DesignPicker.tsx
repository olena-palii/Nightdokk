import { useSyncExternalStore } from 'react';
import { Select } from '@/ui';
import { chooseDesign, DESIGNS, onDesign, shownDesign } from './design';

export function DesignPicker() {
  const design = useSyncExternalStore(onDesign, shownDesign);
  return <Select aria-label="Theme" className="w-36" value={design} options={DESIGNS} onChange={chooseDesign} />;
}
