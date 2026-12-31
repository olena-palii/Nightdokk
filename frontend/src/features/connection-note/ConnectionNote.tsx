import { TroubleNote } from '@/ui';

export function ConnectionNote({ last }: { last: 'list' | 'state' | null }) {
  return (
    <TroubleNote tone="attention" label="Connection">
      No live connection to Nightdokk.{last && ` This is the last ${last} it sent.`}
    </TroubleNote>
  );
}
