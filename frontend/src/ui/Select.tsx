import { SelectBox, type SelectButtonProps, type SelectOption } from './SelectBox';

export interface SelectProps<T extends string> extends SelectButtonProps {
  value: T;
  onChange: (value: T) => void;
  options: readonly SelectOption<T>[];
  variant?: 'field' | 'quiet';
  iconOnly?: boolean;
  iconInListOnly?: boolean;
  listNote?: string;
}

export function Select<T extends string>({ value, onChange, options, variant = 'field', iconInListOnly = false, ...rest }: SelectProps<T>) {
  const picked = options.find((option) => option.value === value);
  const shown = picked && iconInListOnly ? { ...picked, icon: null } : picked;
  return (
    <SelectBox
      {...rest}
      value={value}
      shown={shown}
      chosen={[value]}
      options={options}
      onPick={(option) => onChange(option.value)}
      quiet={variant === 'quiet'}
    />
  );
}
