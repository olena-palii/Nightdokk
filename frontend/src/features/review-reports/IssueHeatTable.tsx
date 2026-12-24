import { heatKey, issueHeat, TOP_TAGS } from '@/domain/reviewReports';
import type { Run } from '@/domain/types';
import type { CSSProperties } from 'react';
import { Panel, cx } from '@/ui';
import { ProfileName } from './ProfileName';
import { TableScroll } from '@/ui';

interface HeatStyle extends CSSProperties {
  '--heat': number;
}

const heatOf = (value: number, peak: number): HeatStyle => ({ '--heat': Math.round((20 * value) / peak) / 20 });

export function IssueHeatTable({ runs }: { runs: readonly Run[] }) {
  const heat = issueHeat(runs);
  const [topTag] = heat.tags;
  return (
    <Panel padding="md" className="min-w-0 space-y-3">
      <h2 className="text-style-heading">What do the reviews of each profile catch?</h2>
      <p className="text-style-caption">
        {topTag ? `${topTag} issues come up most (${String(heat.tagTotals.get(topTag) ?? 0)}). ` : ''}Each cell counts the issues logged
        with that tag in the runs of a profile; darker is more, and an issue with two tags counts in both columns.
        {heat.allTags > heat.tags.length &&
          ` Only the ${String(TOP_TAGS)} most frequent of ${String(heat.allTags)} tags are shown, and the totals count only those.`}
      </p>
      {heat.total === 0 ? (
        <p className="text-style-caption">No tagged issues yet.</p>
      ) : (
        <TableScroll label="Issues by profile and tag, scrollable">
          <table className="w-full heat-grid border-separate text-center text-style-label" aria-label="Issues by profile and tag">
            <thead>
              <tr>
                <th scope="col" className="text-left text-style-caption font-normal">
                  Profile
                </th>
                {heat.tags.map((tag) => (
                  <th key={tag} scope="col" className="text-style-caption font-normal whitespace-nowrap">
                    {tag}
                  </th>
                ))}
                <th scope="col" className="text-style-caption">
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              {heat.profiles.map((profile) => (
                <tr key={profile}>
                  <th scope="row" className="text-left">
                    <ProfileName profile={profile} />
                  </th>
                  {heat.tags.map((tag) => {
                    const value = heat.cells.get(heatKey(profile, tag));
                    return (
                      <td
                        key={tag}
                        className={cx('h-9 min-w-12 tabular-nums font-bold text-heading', value !== undefined && value > 0 && 'heat-cell')}
                        style={value ? heatOf(value, heat.peak) : undefined}>
                        {value ?? ''}
                      </td>
                    );
                  })}
                  <td className="tabular-nums font-bold">{heat.profileTotals.get(profile)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" className="text-left text-style-caption">
                  Total
                </th>
                {heat.tags.map((tag) => (
                  <td key={tag} className="tabular-nums font-bold">
                    {heat.tagTotals.get(tag)}
                  </td>
                ))}
                <td className="tabular-nums font-bold text-heading">{heat.total}</td>
              </tr>
            </tfoot>
          </table>
        </TableScroll>
      )}
    </Panel>
  );
}
