import { ColorDot, PalettePicker, Panel, useSaveNotice } from '@/ui';
import { projectColor } from '@/styles/theme';
import { DemoEventsPanel } from '@/features/demo-events/DemoEventsPanel';
import { SoundSettingsPanel } from '@/features/notification-sounds/SoundSettingsPanel';
import { RunLimitsPanel } from '@/features/run-limits/RunLimitsPanel';
import { repoPathLabel } from '@/domain/newProject';
import { PROJECT_COLORS } from '@/styles/theme';
import { useDemoControls } from '@/store/demo';
import { useProjectsStore } from '@/store/projects';
import { GeneralSettings } from './GeneralSettings';
import { RemoteAccessPanel } from '@/features/remote-access/RemoteAccessPanel';
import { SettingsPage, type SettingsAddress } from './SettingsPage';

function ProjectColorsPanel() {
  const { projects, setProjectPalette } = useProjectsStore();
  const notifySaved = useSaveNotice();
  return (
    <section aria-labelledby="settings-projects-heading">
      <Panel>
        <div className="border-b border-divider px-4 py-3">
          <h2 id="settings-projects-heading" className="text-style-heading">
            Project Colors
          </h2>
          <p className="text-style-caption mt-0.5">Choose a marker color for each project.</p>
        </div>

        <ul className="divide-y divide-divider">
          {projects.map((project) => (
            <li key={project.id} className="flex flex-wrap items-center justify-between gap-4 px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <ColorDot color={projectColor(project.paletteId)} className="h-2.5 w-2.5" />
                <div className="min-w-0">
                  <div className="text-style-subheading truncate">{project.name}</div>
                  <div className="text-style-code text-text-muted truncate">{repoPathLabel(project.repoPath)}</div>
                </div>
              </div>

              <PalettePicker
                value={project.paletteId}
                onChange={(nextPalette) => {
                  const previous = project.paletteId;
                  setProjectPalette(project.id, nextPalette);
                  notifySaved({
                    key: `colors.${project.id}`,
                    message: `${project.name} colors saved: ${nextPalette ? PROJECT_COLORS[nextPalette].label : 'Automatic'}`,
                    undo: () => setProjectPalette(project.id, previous),
                  });
                }}
                label={`${project.name} color`}
              />
            </li>
          ))}
        </ul>
      </Panel>
    </section>
  );
}

export function SettingsView(address: SettingsAddress) {
  const { projects } = useProjectsStore();
  const demo = useDemoControls();

  return (
    <SettingsPage
      {...address}
      sections={[
        { id: 'limits', label: 'Run Limits', content: <RunLimitsPanel /> },
        { id: 'colors', label: 'Project Colors', count: projects.length, content: <ProjectColorsPanel /> },
        { id: 'sounds', label: 'Sounds', content: <SoundSettingsPanel /> },
        { id: 'general', label: 'General', content: <GeneralSettings /> },
        { id: 'remote-access', label: 'Remote access', content: <RemoteAccessPanel /> },
        ...(demo ? [{ id: 'demo', label: 'Demo Events', content: <DemoEventsPanel /> }] : []),
      ]}
    />
  );
}
