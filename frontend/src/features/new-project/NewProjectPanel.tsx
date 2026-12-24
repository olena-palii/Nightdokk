import { Panel } from '@/ui';
import { NewProjectForm } from './NewProjectForm';
import { ProjectCloneRow } from './ProjectCloneRow';
import { useProjectsStore } from '@/store/projects';

export function NewProjectPanel() {
  const { projectClones, cloneProject, removeProjectClone } = useProjectsStore();
  return (
    <section aria-labelledby="projects-add-heading">
      <Panel padding="none">
        <div className="p-4">
          <h2 id="projects-add-heading" className="text-style-heading">
            New project
          </h2>
          <p className="text-style-caption mt-0.5 mb-4">Every project is a clone of its git remote in Nightdokk&apos;s projects folder.</p>
          <NewProjectForm />
        </div>
        {projectClones.length > 0 && (
          <ul aria-label="Clones" className="divide-y divide-divider border-t border-divider">
            {projectClones.map((clone) => (
              <ProjectCloneRow
                key={clone.folder}
                clone={clone}
                onRetry={() => cloneProject(clone)}
                onRemove={() => removeProjectClone(clone.folder)}
              />
            ))}
          </ul>
        )}
      </Panel>
    </section>
  );
}
