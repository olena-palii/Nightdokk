import { createContext, useContext } from 'react';

export type ListField = 'repository' | 'tags' | 'issueRun';

export interface ListDesign {
  fields: ReadonlySet<ListField>;
}

export const ListDesignContext = createContext<ListDesign | null>(null);

export function useListDesign(): ListDesign | null {
  return useContext(ListDesignContext);
}
