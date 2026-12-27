import { CoverPane, Panel, coverColumns, coveredList, cx } from '@/ui';
import { Section } from '@/gallery/chrome';

export function DetailsOverList() {
  return (
    <Section title="Details over a list">
      <div className={cx('grid h-48 w-full grid-cols-1', coverColumns)}>
        <Panel padding="md" className={cx('isolate', coveredList)}>
          The list keeps its width while the details cover it.
        </Panel>
        <CoverPane label="Resize example details" storageKey="nightdokk:gallery-cover">
          <Panel padding="md" className="flex-1">
            Drag the handle to the left.
          </Panel>
        </CoverPane>
      </div>
    </Section>
  );
}
