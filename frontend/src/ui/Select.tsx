import { SelectBox, type SelectButtonProps, type SelectOption } from './SelectBox';

export interface SelectProps<T extends string> extends SelectButtonProps {
  value: T;
  onChange: (value: T) => void;
  options: readonly SelectOption<T>[];
  variant?: 'field' | 'quiet';
  iconOnly?: boolean;
}

export function Select<T extends string>({ value, onChange, options, variant = 'field', ...rest }: SelectProps<T>) {
  const shown = options.find((option) => option.value === value);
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
