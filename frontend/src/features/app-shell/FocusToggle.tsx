import { Maximize2, Minimize2 } from 'lucide-react';
import { useReadingMode } from './readingMode';

export function FocusToggle() {
  const readingMode = useReadingMode();
  return (
    <button
      type="button"
      className="focus-toggle"
      aria-label={readingMode.reading ? 'Exit focus mode' : 'Enter focus mode'}
      title={readingMode.reading ? 'Exit focus mode (Esc)' : 'Focus on this page'}
      onClick={() => readingMode.setReading(!readingMode.reading)}>
      {readingMode.reading ? <Minimize2 size={16} aria-hidden /> : <Maximize2 size={16} aria-hidden />}
    </button>
  );
}
