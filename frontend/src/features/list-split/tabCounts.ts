export function tabCounts<Item, Tab extends string>(items: readonly Item[] | null, tabOf: (item: Item) => Tab) {
  return (tab: Tab) => items?.filter((item) => tabOf(item) === tab).length;
}
