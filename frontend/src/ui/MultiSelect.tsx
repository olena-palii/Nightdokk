import { SELECT_ALL, SelectBox, type SelectButtonProps, type SelectOption } from './SelectBox';

export interface MultiSelectProps extends SelectButtonProps {
  values: readonly string[];
  onChange: (values: string[]) => void;
  options: readonly SelectOption<string>[];
  anyLabel: string;
}

/** @galleryOnly */
export function MultiSelect({ values, onChange, options, anyLabel, ...rest }: MultiSelectProps) {
  const chosen = options.filter(({ value }) => values.includes(value));
  const all = options.length > 0 && chosen.length === options.length;
  const labels = all ? [] : chosen.map(({ label }) => label);
  const [first = anyLabel, ...others] = labels;
  const pick = (value: string) => {
    if (value === SELECT_ALL) onChange(all ? [] : options.map((option) => option.value));
    else onChange(values.includes(value) ? values.filter((other) => other !== value) : [...values, value]);
  };
  return (
    <SelectBox
      {...rest}
      several
      title={labels.length > 0 ? labels.join(', ') : undefined}
      value={values.join(' ')}
      shown={{ label: others.length > 0 ? `${first} +${String(others.length)}` : first }}
      chosen={all ? [SELECT_ALL, ...values] : values}
      options={options.length > 0 ? [{ value: SELECT_ALL, label: 'Select all' }, ...options] : options}
      onPick={pick}
    />
  );
}
