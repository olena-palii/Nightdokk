import { SelectBox, type BoxOption, type SelectButtonProps, type SelectOption } from './SelectBox';

export interface MultiSelectProps extends SelectButtonProps {
  values: readonly string[];
  onChange: (values: string[]) => void;
  options: readonly SelectOption<string>[];
  anyLabel: string;
}

/** @galleryOnly */
export function MultiSelect({ values, onChange, options, anyLabel, ...rest }: MultiSelectProps) {
  const chosen = options.filter(({ value }) => values.includes(value));
  const every = options.length > 0 && chosen.length === options.length;
  const labels = every ? [] : chosen.map(({ label }) => label);
  const [first = anyLabel, ...others] = labels;
  const all: BoxOption<string> = { value: '', label: 'Select all', all: every ? 'every' : chosen.length > 0 ? 'some' : 'none' };
  const pick = (option: BoxOption<string>) => {
    if (option.all) onChange(every ? [] : options.map(({ value }) => value));
    else onChange(values.includes(option.value) ? values.filter((other) => other !== option.value) : [...values, option.value]);
  };
  return (
    <SelectBox
      {...rest}
      several
      title={labels.length > 0 ? labels.join(', ') : undefined}
      value={values.join(' ')}
      shown={{ label: others.length > 0 ? `${first} +${String(others.length)}` : first }}
      chosen={values}
      options={options.length > 0 ? [all, ...options] : options}
      onPick={pick}
    />
  );
}
