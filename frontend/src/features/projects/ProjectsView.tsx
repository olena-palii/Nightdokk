import { ProjectColorPicker } from './ProjectColorPicker';
import { ProjectIconPicker } from './ProjectIconPicker';
import { needsAttention } from '@/domain/format';
import { repoPathLabel } from '@/domain/newProject';
import { NewProjectPanel } from '@/features/new-project/NewProjectPanel';

import { Badge, Button, CodeTag, ColorDot, PageHeader, Panel, SaveNoticeProvider } from '@/ui';
import { projectColor } from '@/styles/theme';
import { useProjectsStore } from '@/store/projects';
import { useBoardsStore } from '@/store/boards';
import { useRunsStore } from '@/store/runs';

export function ProjectsView() {
  const { projects, selectedProjectIds, setProjectIcon, selectAllProjects } = useProjectsStore();
  const { boards } = useBoardsStore();
  const { runs } = useRunsStore();

  const allSelected = selectedProjectIds.length === projects.length;

  return (
    <SaveNoticeProvider>
      <div className="space-y-6">
        <PageHeader
          title="Projects"
          actions={
            !allSelected ? (
              <Button size="sm" variant="secondary" onClick={selectAllProjects}>
                Show all projects
              </Button>
            ) : undefined
          }
        />

        <section aria-labelledby="projects-list-heading">
          <Panel padding="none">
            <div className="flex items-center justify-between border-b border-divider px-4 py-3">
              <div>
                <h2 id="projects-list-heading" className="text-style-heading">
                  Workspace Projects
                </h2>
                <p className="text-style-caption mt-0.5">
                  {selectedProjectIds.length} of {projects.length} active in workspace filter
                </p>
              </div>
            </div>

            <ul aria-labelledby="projects-list-heading" className="grid gap-3 p-3 xl:grid-cols-2">
              {projects.map((project) => {
                const isVisible = selectedProjectIds.includes(project.id);
                const isSoleFocus = isVisible && selectedProjectIds.length === 1;
                const activeBoardsCount = boards.filter((board) => board.projectId === project.id && !board.archived).length;
                const projectRuns = runs.filter((run) => run.projectId === project.id);
                const attentionCount = projectRuns.filter(needsAttention).length;

                return (
                  <Panel
                    as="li"
                    padding="md"
                    key={project.id}
                    className="flex min-w-0 flex-col items-start justify-between gap-4 bg-surface">
                    <div className="flex w-full min-w-0 items-center gap-3">
                      <ColorDot color={projectColor(project.paletteId)} className="h-3 w-3 shrink-0" />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-style-subheading truncate">{project.name}</span>
                          <CodeTag>{project.key}</CodeTag>
                          {attentionCount > 0 && (
                            <Badge tone="attention">
                              {attentionCount} {attentionCount === 1 ? 'run needs' : 'runs need'} attention
                            </Badge>
                          )}
                          {isSoleFocus ? <Badge tone="run">Focused</Badge> : null}
                        </div>
                        <div className="text-style-code text-text-muted truncate">{repoPathLabel(project.repoPath)}</div>
                        <div className="text-style-caption mt-0.5">
                          {activeBoardsCount} {activeBoardsCount === 1 ? 'board' : 'boards'} · {projectRuns.length} runs
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <ProjectColorPicker project={project} />

                      <ProjectIconPicker
                        label={`${project.name} icon`}
                        value={project.icon}
                        onChange={(next) => setProjectIcon(project.id, next)}
                      />
                    </div>
                  </Panel>
                );
              })}
            </ul>
          </Panel>
        </section>
        <NewProjectPanel />
      </div>
    </SaveNoticeProvider>
  );
}
