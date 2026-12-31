import type { AgentTab } from '@/domain/route';
import { Tabs, type TabItem } from '@/ui';

const TABS: readonly Omit<TabItem<AgentTab>, 'count'>[] = [
  { id: 'requests', label: 'Requests' },
  { id: 'ready', label: 'Ready for review', shortLabel: 'Ready' },
  { id: 'orchestrators', label: 'Running' },
  { id: 'done', label: 'Done' },
];

export interface AgentTabsProps<Tab extends AgentTab> {
  counts: Readonly<Record<Tab, number | undefined>>;
  value: Tab;
  onChange: (tab: Tab) => void;
}

export function AgentTabs<Tab extends AgentTab>({ counts, value, onChange }: AgentTabsProps<Tab>) {
  const isShown = (tab: Omit<TabItem<AgentTab>, 'count'>): tab is Omit<TabItem<Tab>, 'count'> => tab.id in counts;
  return (
    <div className="@container shrink-0">
      <Tabs
        label="Agents view sections"
        tabs={TABS.filter(isShown).map((tab) => ({ ...tab, count: counts[tab.id] }))}
        value={value}
        onChange={onChange}
        className="flex-wrap @max-[34rem]:gap-0 @max-[34rem]:[&>button]:gap-1 @max-[34rem]:[&>button]:px-1 @max-[34rem]:[&>button>span:last-child]:px-1 @max-[23rem]:[&>button]:flex-col @max-[23rem]:[&>button]:justify-end @max-[23rem]:[&>button]:gap-0.5"
      />
    </div>
  );
}
