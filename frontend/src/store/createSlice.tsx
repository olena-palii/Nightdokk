import { createContext, useContext, type ReactNode } from 'react';

export type Provide = (children: ReactNode) => ReactNode;

export function createOptionalSlice<T>() {
  const Context = createContext<T | null>(null);
  const useSlice = (): T | null => useContext(Context);
  const provide =
    (value: T): Provide =>
    (children) => <Context.Provider value={value}>{children}</Context.Provider>;
  return [useSlice, provide] as const;
}

export function createSlice<T>(name: string) {
  const [useOptionalSlice, provide] = createOptionalSlice<T>();
  const useSlice = (): T => {
    const value = useOptionalSlice();
    if (value === null) throw new Error(`The ${name} store is not provided`);
    return value;
  };
  return [useSlice, provide] as const;
}

export function StoreProviders({ slices, children }: { slices: readonly Provide[]; children: ReactNode }) {
  return slices.reduceRight((inner, provide) => provide(inner), children);
}
