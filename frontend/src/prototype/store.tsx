import type { ProjectSetupStore } from '@/store/projectSetup';
import type { Setter } from './slices/setter';
import { provideHome } from '@/store/home';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import type { ProjectSetup, ProjectSetups } from '@/domain/projectSetup';
import { reviewRuns, type ReviewSources } from './managerReview';
import type { ProjectClone } from '@/domain/newProject';
import type { Run } from '@/domain/types';
import { PROJECT_DOCS } from '@/mocks/projectDocs';
import { MANAGER_BOT_RUNS } from '@/mocks/hiddenRuns';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { mockPlanOf } from '@/mocks/runPlans';
import { withHomeRuns } from '@/mocks/homeRuns';
import { provideBackups } from '@/store/backups';
import { provideBlindTests } from '@/store/blindTests';
import { provideBoards } from '@/store/boards';
import { ChatDraftProvider } from '@/store/chatDrafts';
import { provideChats } from '@/store/chats';
import { StoreProviders, type Provide } from '@/store/createSlice';
import { provideDefaultTheme } from '@/store/defaultTheme';
import { provideDemoControls } from '@/store/demo';
import { provideDesigns } from '@/store/designs';
import { provideExperiments } from '@/store/experiments';
import { provideInsights } from '@/store/insights';
import { provideProjectSetup } from '@/store/projectSetup';
import { provideIssues } from '@/store/issues';
import { provideLibrary } from '@/store/library';
import { provideLimits } from '@/store/limits';
import { provideManagers } from '@/store/managers';
import { provideNotes } from '@/store/notes';
import { provideProfiles } from '@/store/profiles';
import { provideProjectDocs } from '@/store/projectDocs';
import { provideProjects } from '@/store/projects';
import { provideRemoteAccess } from '@/store/remoteAccess';
import { provideRunLoad } from '@/store/runLoad';
import { provideRunPlans } from '@/store/runPlans';
import { provideRollbacks } from '@/store/rollbacks';
import { provideRuns } from '@/store/runs';
import { provideInstallation } from '@/store/installation';
import { provideUpdates } from '@/store/updates';
import { provideVersionRollback } from '@/store/versionRollback';
import { provideSounds } from '@/store/sounds';
import { provideAccounts } from '@/store/accounts';
import { provideModels } from '@/store/models';
import { useMockAccounts } from './slices/accounts';
import { useMockModels } from './slices/models';
import { useMockBackups } from './slices/backups';
import { INITIAL_BLIND_RUNS, useMockBlindTests } from './slices/blindTests';
import { useMockBoards } from './slices/boards';
import { useMockChats } from './slices/chats';
import { useMockDefaultTheme } from './slices/defaultTheme';
import { useMockDesigns } from './slices/designs';
import { useMockDemo } from './slices/demo';
import { useMockExperiments } from './slices/experiments';
import { MOCK_INSIGHTS } from './slices/insights';
import { useMockIssues } from './slices/issues';
import { useMockProjectSetup } from './slices/projectSetup';
import { useMockLibrary } from './slices/library';
import { useMockHome } from './slices/home';
import { useMockLimits } from './slices/limits';
import { useMockManagers } from './slices/managers';
import { useMockNotes } from './slices/notes';
import { useMockProfiles } from './slices/profiles';
import { useMockProjects } from './slices/projects';
import { useMockRemoteAccess } from './slices/remoteAccess';
import { MOCK_RUN_LOAD } from './slices/runLoad';
import { useMockRollbacks } from './slices/rollbacks';
import { useMockRuns } from './slices/runs';
import { useQueuedRuns } from './useQueuedRuns';
import { runsAtAddress } from './runsAtAddress';
import { useMockInstallation } from './slices/installation';
import { useMockUpdates } from './slices/updates';
import { useMockVersionRollback } from './slices/versionRollback';
import { useMockSounds } from './slices/sounds';

export interface PrototypeStoreProviderProps {
  initialRuns?: Run[];
  /** @galleryOnly */
  initialProjectClones?: ProjectClone[];
  initialSetups?: ProjectSetups;
  children: ReactNode;
}

function useReviewingSetup(store: ProjectSetupStore, sources: ReviewSources, setRuns: Setter<Run[]>): ProjectSetupStore {
  const { managers, tickets } = sources;
  return useMemo(
    () => ({
      ...store,
      update: (projectId: string, patch: Partial<ProjectSetup>) => {
        store.update(projectId, patch);
        const { decides } = patch;
        if (decides) setRuns((previous) => reviewRuns(previous, projectId, decides, { managers, tickets }));
      },
    }),
    [store, managers, tickets, setRuns],
  );
}

function useMockSlices(initialRuns: Run[], initialProjectClones: ProjectClone[], initialSetups?: ProjectSetups): Provide[] {
  const projects = useMockProjects(initialProjectClones);
  const { nextKey } = projects;
  const { projects: projectList } = projects.store;
  const models = useMockModels();
  const runs = useMockRuns(initialRuns, models.settings);
  const { setRuns } = runs;
  const accounts = useMockAccounts();
  const limits = useMockLimits(accounts.store.accounts);
  const home = useMockHome();
  const profiles = useMockProfiles(projects.store.projects.map((project) => project.id));
  const notes = useMockNotes();
  const boards = useMockBoards({
    runs: runs.store.runs,
    cancelRun: runs.store.cancelRun,
    messageRun: runs.store.messageRun,
    nextKey,
  });
  const projectSetup = useMockProjectSetup(initialSetups);
  const { setupOf } = projectSetup;
  const approvalOf = useCallback(
    (projectId: string) => ({
      approver: setupOf(projectId).decides,
      lead: `${projectList.find(({ id }) => id === projectId)?.name ?? projectId} lead`,
    }),
    [setupOf, projectList],
  );
  const designs = useMockDesigns(boards.store.tickets, approvalOf, runs.store.runs);
  const { tickets } = boards.store;
  const managers = useMockManagers({ projects: projectList, boards: boards.store.boards, setBoards: boards.setBoards, projectSetup });
  const setupStore = useReviewingSetup(projectSetup, { managers: managers.store.managers, tickets }, setRuns);
  const boardsStore = useMemo(() => ({ ...boards.store, ...managers.boardArchive }), [boards.store, managers.boardArchive]);
  const issues = useMockIssues({ ...boards.store, runs: runs.store.runs, nextKey });
  const runsStore = useQueuedRuns(runs.store, tickets, {
    load: limits.store,
    accounts: accounts.store.accounts,
    limits: limits.store.limits,
    models: models.settings,
    waitMin: limits.store.runLimits.fallbackWaitMin,
    setRuns,
  });
  const experiments = useMockExperiments();
  const chats = useMockChats();
  const sounds = useMockSounds();
  const backups = useMockBackups();
  const defaultTheme = useMockDefaultTheme();
  const remoteAccess = useMockRemoteAccess();
  const rollbacks = useMockRollbacks();
  const versionRollback = useMockVersionRollback(rollbacks.rollbacks);
  const updates = useMockUpdates(versionRollback.rolledBack);
  const installation = useMockInstallation(versionRollback.rolledBack);
  const blindTests = useMockBlindTests(setRuns, runs.nextSessionId, models.settings, limits.store.runLimits);
  const library = useMockLibrary();
  const demo = useMockDemo(blindTests.completeBlindRounds);

  return [
    provideProjects(projects.store),
    provideHome(home.store),
    provideProjectDocs(MOCK_PROJECT_DOCS),
    provideRuns(runsStore),
    provideLimits(limits.store),
    provideAccounts(accounts.store),
    provideProfiles(profiles),
    provideNotes(notes.store),
    provideBoards(boardsStore),
    provideDesigns(designs.store),
    provideIssues(issues.store),
    provideExperiments(experiments.store),
    provideChats(chats.store),
    provideSounds(sounds.store),
    provideBackups(backups.store),
    provideDefaultTheme(defaultTheme.store),
    provideRemoteAccess(remoteAccess.store),
    provideUpdates(updates),
    provideVersionRollback(versionRollback),
    provideRollbacks(rollbacks),
    provideInstallation(installation.store),
    provideBlindTests(blindTests.store),
    provideInsights(MOCK_INSIGHTS),
    provideRunLoad(MOCK_RUN_LOAD),
    provideLibrary(library.store),
    provideRunPlans(MOCK_RUN_PLANS),
    provideDemoControls(demo.store),
    provideManagers(managers.store),
    provideProjectSetup(setupStore),
    provideModels(models),
  ];
}

const MOCK_PROJECT_DOCS = { projectDocs: PROJECT_DOCS };
const MOCK_RUN_PLANS = { planOf: mockPlanOf };

const DEFAULT_RUNS: Run[] = withHomeRuns([...INITIAL_RUNS, ...MANAGER_BOT_RUNS, ...INITIAL_BLIND_RUNS]);

export function PrototypeStoreProvider({ initialRuns, initialProjectClones = [], initialSetups, children }: PrototypeStoreProviderProps) {
  const [defaultRuns] = useState(() => runsAtAddress(window.location.search, DEFAULT_RUNS));
  const slices = useMockSlices(initialRuns ?? defaultRuns, initialProjectClones, initialSetups);
  return (
    <StoreProviders slices={slices}>
      <ChatDraftProvider>{children}</ChatDraftProvider>
    </StoreProviders>
  );
}
