import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export interface PageHeadSlot {
  element: HTMLElement | null;
  trailing?: ReactNode;
}

export const PageHeadContext = createContext<PageHeadSlot | null>(null);

export function PageHeadTrailing() {
  return useContext(PageHeadContext)?.trailing ?? null;
}

export function InPageHead({ children }: { children: ReactNode }) {
  const slot = useContext(PageHeadContext);
  if (!slot) return children;
  return slot.element ? createPortal(children, slot.element) : null;
}
