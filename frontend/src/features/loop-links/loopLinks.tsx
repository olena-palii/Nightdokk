import { createContext, useContext } from 'react';

export interface LoopLinks {
  openTag: (tag: string) => void;
  openExperiment: (experimentId: string) => void;
  openIssue: (issueId: string) => void;
  openRun: (runId: string) => void;
}

const idle = () => undefined;

const LoopLinksContext = createContext<LoopLinks>({
  openTag: idle,
  openExperiment: idle,
  openIssue: idle,
  openRun: idle,
});

export const LoopLinksProvider = LoopLinksContext.Provider;

export function useLoopLinks(): LoopLinks {
  return useContext(LoopLinksContext);
}
