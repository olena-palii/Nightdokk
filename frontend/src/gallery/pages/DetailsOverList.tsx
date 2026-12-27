import { CoverPane, Panel, coveredList, cx, usePaneWidth } from '@/ui';
import { Section } from '@/gallery/chrome';

export function DetailsOverList() {
  const width = usePaneWidth('nightdokk:gallery-details-width');
  return (
    <Section title="Details over a list">
      <div style={width.style} className="grid h-48 w-full grid-cols-1">
        <Panel padding="md" className={cx('isolate', coveredList)}>
          The list keeps its width while the details cover it.
        </Panel>
        <CoverPane label="Resize example details" width={width}>
          <Panel padding="md" className="flex-1">
            Drag the handle to resize.
          </Panel>
        </CoverPane>
      </div>
    </Section>
  );
}
