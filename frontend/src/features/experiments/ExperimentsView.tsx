import { useState } from 'react';

import type { ExperimentCategory, ExperimentStatus } from '@/domain/types';
import { Button, Chip, EmptyState, PageHeader, Panel, Tabs, type TabItem } from '@/ui';
import { ExperimentDialog } from '@/features/experiment-form/ExperimentDialog';
import { experimentDraft, newExperimentDraft, type ExperimentDraft } from '@/features/experiment-form/experimentDraft';
import { EXPERIMENT_CATEGORIES, EXPERIMENT_STATUSES } from '@/features/experiment-options/experimentStatus';
import { ExperimentCard } from './ExperimentCard';
import { ExperimentManagerBot } from './ExperimentManagerBot';
import { ExperimentReportView } from './ExperimentReportView';
import { ImprovementLoop } from '@/features/improvement-loop/ImprovementLoop';
import { useProjectsStore } from '@/store/projects';
import { useExperimentsStore } from '@/store/experiments';

function CategoryFilterBar({
  value,
  onChange,
}: {
  value: ExperimentCategory | 'all';
  onChange: (next: ExperimentCategory | 'all') => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by category">
      <Chip selected={value === 'all'} onClick={() => onChange('all')}>
        All types
      </Chip>
      {EXPERIMENT_CATEGORIES.map((item) => (
        <Chip key={item.id} selected={value === item.id} onClick={() => onChange(item.id)}>
          {item.label}
        </Chip>
      ))}
    </div>
  );
}

export interface ExperimentsViewProps {
  experimentId?: string;
  onOpenExperiment?: (experimentId: string) => void;
  backLabel?: string;
  onBack?: () => void;
}

function useReport({ experimentId, onOpenExperiment, backLabel = 'Experiments', onBack }: ExperimentsViewProps) {
  const [localId, setLocalId] = useState<string | null>(null);
  return {
    id: onOpenExperiment ? experimentId : localId,
    open: onOpenExperiment ?? setLocalId,
    backLabel,
    close: onBack ?? (() => setLocalId(null)),
  };
}

export function ExperimentsView(props: ExperimentsViewProps = {}) {
  const { projects, selectedProjectIds, isProjectVisible } = useProjectsStore();
  const { experiments, addExperiment, updateExperiment } = useExperimentsStore();
  const [statusTab, setStatusTab] = useState<ExperimentStatus>('active');
  const [categoryFilter, setCategoryFilter] = useState<ExperimentCategory | 'all'>('all');
  const report = useReport(props);
  const [draft, setDraft] = useState<ExperimentDraft | null>(null);

  const visibleExperiments = experiments.filter((exp) => exp.projectIds.length === 0 || exp.projectIds.some((id) => isProjectVisible(id)));
  const byStatus = visibleExperiments.filter((exp) => exp.status === statusTab);
  const displayedExperiments = categoryFilter === 'all' ? byStatus : byStatus.filter((exp) => exp.category === categoryFilter);

  const statusTabs: TabItem<ExperimentStatus>[] = EXPERIMENT_STATUSES.map((item) => ({
    id: item.id,
    label: item.label,
    count: visibleExperiments.filter((exp) => exp.status === item.id).length,
    tone: item.tone,
  }));
  const activeStatusLabel = EXPERIMENT_STATUSES.find((item) => item.id === statusTab)?.label.toLowerCase() ?? statusTab;

  const reportExperiment = experiments.find((exp) => exp.id === report.id);

  if (reportExperiment) {
    return (
      <>
        <ExperimentReportView experiment={reportExperiment} backLabel={report.backLabel} onBack={report.close} />
        <ExperimentManagerBot reportExperiment={reportExperiment} />
      </>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Experiments"
        subtitle="Did the change help? Each experiment compares the numbers before and after one change."
        actions={
          <Button
            variant="primary"
            size="sm"
            aria-haspopup="dialog"
            onClick={() => setDraft(newExperimentDraft(statusTab, selectedProjectIds))}>
            Create experiment
          </Button>
        }
      />

      <ImprovementLoop current="experiments" />

      <section aria-label="Experiments by status" className="space-y-3">
        <Tabs label="Experiment status" value={statusTab} onChange={setStatusTab} tabs={statusTabs} />

        <CategoryFilterBar value={categoryFilter} onChange={setCategoryFilter} />

        {displayedExperiments.length === 0 ? (
          <Panel>
            <EmptyState>No {activeStatusLabel} experiments match the selected filters.</EmptyState>
          </Panel>
        ) : (
          <div className="space-y-3">
            {displayedExperiments.map((exp) => (
              <ExperimentCard key={exp.id} exp={exp} onEdit={(record) => setDraft(experimentDraft(record))} onReport={report.open} />
            ))}
          </div>
        )}
      </section>

      <ExperimentDialog
        draft={draft}
        projects={projects}
        onChange={setDraft}
        onClose={() => setDraft(null)}
        onSave={(id, input) => {
          if (id) updateExperiment(id, input);
          else addExperiment(input);
          setDraft(null);
        }}
      />

      <ExperimentManagerBot />
    </div>
  );
}
