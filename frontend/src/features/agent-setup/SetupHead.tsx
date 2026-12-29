import { PageHeader, Tabs } from '@/ui';

export type SetupTab = 'orchestrators' | 'managers';

const TABS = [
  { id: 'orchestrators', label: 'Orchestrators' },
  { id: 'managers', label: 'Managers' },
] as const;

export function SetupHead({ tab, subtitle, onTabChange }: { tab: SetupTab; subtitle: string; onTabChange: (tab: SetupTab) => void }) {
  return (
    <>
      <PageHeader title={tab === 'managers' ? 'Manager setup' : 'Agent setup'} subtitle={subtitle} />
      <Tabs label="Kind of agent" placement="head" tabs={TABS} value={tab} onChange={onTabChange} />
    </>
  );
}
