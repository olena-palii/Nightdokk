import { createContext, useContext } from 'react';

export interface ManagerDock {
  launcher: HTMLElement | null;
}

export const ManagerDockContext = createContext<ManagerDock | null>(null);

export function useManagerDock(): ManagerDock | null {
  return useContext(ManagerDockContext);
}
