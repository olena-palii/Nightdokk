import { Glyph } from '@/ui';
import { useThemeName } from '@/ui/cssColor';
import { chooseAppearance } from './appearance';

export function ThemeButton() {
  const next = useThemeName() === 'dark' ? 'light' : 'dark';
  const label = `Switch to the ${next} theme`;
  return (
    <button type="button" className="mast-button" aria-label={label} title={label} onClick={() => chooseAppearance(next)}>
      <Glyph name={next === 'dark' ? 'moon' : 'sun'} size={18} />
    </button>
  );
}
