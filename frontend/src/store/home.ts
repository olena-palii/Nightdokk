import { createSlice } from './createSlice';

export interface PickedLead {
  id: string;
  filter: string;
}

export interface HomeStore {
  pickedLead: PickedLead | null;
  pickLead: (lead: PickedLead) => void;
  seenTicketIds: ReadonlySet<string>;
  takeOffHome: (ticketId: string) => void;
}

export const [useHomeStore, provideHome] = createSlice<HomeStore>('home');
