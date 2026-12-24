import type { ReactNode } from 'react';
import { Panel, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from '@/ui';
import { DefinitionLink } from '@/features/definition-link/DefinitionLink';
import { TableScroll } from '@/ui';
import { skillNames } from './usage';
import { formatPerRun, metricLabels, usageMetrics, type DefinitionUsage, type UsageTotals } from '@/domain/usageMetrics';

export function UsageSummary({ totals, sinceDate }: { totals: UsageTotals; sinceDate?: string }) {
  return (
    <Panel padding="md">
      <h3 className="text-style-heading">Usage</h3>
      <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {(['runs', ...usageMetrics] as const).map((metric) => (
          <div key={metric} className="flex flex-col justify-between rounded-panel bg-surface-muted px-3 py-2.5">
            <dt className="text-style-caption font-medium">{metric === 'runs' ? 'Runs' : metricLabels[metric]}</dt>
            <dd className="mt-0.5 text-style-title tabular-nums">{totals[metric].toLocaleString()}</dd>
            <dd className="text-style-caption tabular-nums">
              {metric === 'runs' ? (sinceDate ? `since ${sinceDate}` : 'recorded total') : formatPerRun(metric, totals)}
            </dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

export function UsageByDefinition({ definitions }: { definitions: DefinitionUsage[] }) {
  return (
    <UsageTable
      title="Usage by definition"
      rowLabel="Definition"
      description="The full numbers behind the flags above. A run can use multiple definitions and count toward each row."
      rows={definitions.map(({ name, totals }) => ({
        key: name,
        label: (
          <>
            <DefinitionLink name={name} />
            <span className="block text-style-caption">{skillNames.includes(name) ? 'Skill' : 'Agent'}</span>
          </>
        ),
        totals,
      }))}
    />
  );
}

export function VersionComparison({ definition, ownPage }: { definition: DefinitionUsage; ownPage?: boolean }) {
  return (
    <UsageTable
      title="Version comparison"
      rowLabel="Version"
      description="Totals and per-run averages for every version used in recorded runs."
      rows={definition.versions.map(({ version, totals }) => ({
        key: String(version),
        label: ownPage ? `v${String(version)}` : <DefinitionLink name={definition.name} version={version} />,
        totals,
      }))}
    />
  );
}

function UsageTable({
  title,
  rowLabel,
  description,
  rows,
}: {
  title: string;
  rowLabel: string;
  description: string;
  rows: { key: string; label: ReactNode; totals: UsageTotals }[];
}) {
  return (
    <Panel className="min-w-0 overflow-hidden">
      <div className="space-y-0.5 px-4 py-3">
        <h3 className="text-style-heading">{title}</h3>
        <p className="text-style-caption">{description}</p>
      </div>
      <TableScroll label={title}>
        <Table className="relative min-w-[29rem]">
          <caption className="sr-only">{title}</caption>
          <TableHead>
            <TableHeaderCell>{rowLabel}</TableHeaderCell>
            <TableHeaderCell align="right">Runs</TableHeaderCell>
            {usageMetrics.map((metric) => (
              <TableHeaderCell key={metric} align="right">
                {metricLabels[metric]}
              </TableHeaderCell>
            ))}
          </TableHead>
          <TableBody>
            {rows.map(({ key, label, totals }) => (
              <TableRow key={key}>
                <th scope="row" className="px-4 py-2 text-left text-style-label whitespace-nowrap text-heading">
                  {label}
                </th>
                <TableCell align="right" className="align-top text-style-label text-heading">
                  {totals.runs.toLocaleString()}
                </TableCell>
                {usageMetrics.map((metric) => (
                  <TableCell key={metric} align="right" className="whitespace-nowrap">
                    <div className="text-style-label text-heading">{totals[metric].toLocaleString()}</div>
                    <div className="text-style-caption">{totals.runs ? formatPerRun(metric, totals) : '—'}</div>
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableScroll>
    </Panel>
  );
}
