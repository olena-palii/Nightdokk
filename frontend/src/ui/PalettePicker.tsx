import { PROJECT_COLORS, type ThemePaletteId } from '@/styles/theme';
import { Select } from './Select';
import type { SelectOption } from './SelectBox';

export interface PalettePickerProps {
  label: string;
  value: ThemePaletteId | null;
  onChange: (value: ThemePaletteId | null) => void;
}

const AUTOMATIC = 'automatic';
type PaletteChoice = ThemePaletteId | typeof AUTOMATIC;

function swatch(color: string | undefined) {
  return <span aria-hidden="true" className="size-3 shrink-0 border rounded-dot border-current" style={{ color, background: color }} />;
}

export function PalettePicker({ label, value, onChange }: PalettePickerProps) {
  const options: SelectOption<PaletteChoice>[] = [
    { value: AUTOMATIC, label: 'Automatic', icon: swatch(undefined) },
    ...(Object.keys(PROJECT_COLORS) as ThemePaletteId[]).map((id) => ({
      value: id,
      label: PROJECT_COLORS[id].label,
      icon: swatch(PROJECT_COLORS[id].color),
    })),
  ];
  return (
    <Select
      aria-label={label}
      value={value ?? AUTOMATIC}
      options={options}
      onChange={(choice) => onChange(choice === AUTOMATIC ? null : choice)}
      className="w-44"
    />
  );
}
