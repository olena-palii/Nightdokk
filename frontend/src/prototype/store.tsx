import { useCallback, useMemo, type ReactNode } from 'react';
import type { Manager } from '@/domain/managers';
import { reviewRuns } from './managerReview';
import type { ProjectClone } from '@/domain/newProject';
import type { Run } from '@/domain/types';
import { PROJECT_DOCS } from '@/mocks/projectDocs';
import { MANAGER_BOT_RUNS } from '@/mocks/hiddenRuns';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { mockPlanOf } from '@/mocks/runPlans';
import { RUN_JOURNALS } from '@/mocks/runDecisions';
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
import { provideInbox } from '@/store/inbox';
import { provideInsights } from '@/store/insights';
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
import { provideRunDecisions } from '@/store/runDecisions';
import { provideRuns } from '@/store/runs';
import { provideInstallation } from '@/store/installation';
import { provideUpdates } from '@/store/updates';
import { provideSounds } from '@/store/sounds';
import { useMockBackups } from './slices/backups';
import { INITIAL_BLIND_RUNS, useMockBlindTests } from './slices/blindTests';
import { useMockBoards } from './slices/boards';
import { useMockChats } from './slices/chats';
import { useMockDefaultTheme } from './slices/defaultTheme';
import { useMockDesigns } from './slices/designs';
import { useMockDemo } from './slices/demo';
import { useMockExperiments } from './slices/experiments';
import { useMockInbox } from './slices/inbox';
import { MOCK_INSIGHTS } from './slices/insights';
import { useMockIssues } from './slices/issues';
import { useMockLibrary } from './slices/library';
import { useMockLimits } from './slices/limits';
import { useMockManagers } from './slices/managers';
import { useMockNotes } from './slices/notes';
import { useMockProfiles } from './slices/profiles';
import { useMockProjects } from './slices/projects';
import { useMockRemoteAccess } from './slices/remoteAccess';
import { MOCK_RUN_LOAD } from './slices/runLoad';
import { useMockRuns } from './slices/runs';
import { useMockInstallation } from './slices/installation';
import { useMockUpdates } from './slices/updates';
import { useMockSounds } from './slices/sounds';

export interface PrototypeStoreProviderProps {
  initialRuns?: Run[];
  /** @galleryOnly */
  initialProjectClones?: ProjectClone[];
  children: ReactNode;
}

function useMockSlices(initialRuns: Run[], initialProjectClones: ProjectClone[]): Provide[] {
  const projects = useMockProjects(initialProjectClones);
  const { nextKey } = projects;
  const { projects: projectList, selectedProjectIds } = projects.store;
  const runs = useMockRuns(initialRuns);
  const { setRuns } = runs;
  const limits = useMockLimits();
  const profiles = useMockProfiles();
  const notes = useMockNotes(projectList);
  const boards = useMockBoards({
    runs: runs.store.runs,
    cancelRun: runs.store.cancelRun,
    messageRun: runs.store.messageRun,
    nextKey,
  });
  const designs = useMockDesigns(boards.store);
  const { tickets } = boards.store;
  const reviewWaitingRuns = useCallback(
    (list: readonly Manager[], managerId: string) => setRuns((previous) => reviewRuns(previous, managerId, { managers: list, tickets })),
    [setRuns, tickets],
  );
  const managers = useMockManagers({
    boards: boards.store.boards,
    setBoards: boards.setBoards,
    changeDesigns: designs.changeDesigns,
    reviewWaitingRuns,
  });
  const boardsStore = useMemo(() => ({ ...boards.store, ...managers.boardArchive }), [boards.store, managers.boardArchive]);
  const issues = useMockIssues({ ...boards.store, runs: runs.store.runs, nextKey });
  const inbox = useMockInbox({
    projects: projectList,
    selectedProjectIds,
    boards: boards.store.boards,
    stories: boards.store.stories,
    nextKey,
    addNote: notes.store.addNote,
    createIdea: designs.store.createIdea,
    removeIdea: designs.removeIdea,
    setIssues: issues.setIssues,
    setBoards: boards.setBoards,
    setTickets: boards.setTickets,
  });
  const experiments = useMockExperiments();
  const chats = useMockChats();
  const sounds = useMockSounds();
  const backups = useMockBackups();
  const defaultTheme = useMockDefaultTheme();
  const remoteAccess = useMockRemoteAccess();
  const updates = useMockUpdates();
  const installation = useMockInstallation();
  const blindTests = useMockBlindTests(setRuns, runs.nextSessionId);
  const library = useMockLibrary();
  const demo = useMockDemo(blindTests.completeBlindRounds);

  return [
    provideProjects(projects.store),
    provideProjectDocs(MOCK_PROJECT_DOCS),
    provideRuns(runs.store),
    provideLimits(limits.store),
    provideProfiles(profiles),
    provideNotes(notes.store),
    provideBoards(boardsStore),
    provideDesigns(designs.store),
    provideIssues(issues.store),
    provideInbox(inbox.store),
    provideExperiments(experiments.store),
    provideChats(chats.store),
    provideSounds(sounds.store),
    provideBackups(backups.store),
    provideDefaultTheme(defaultTheme.store),
    provideRemoteAccess(remoteAccess.store),
    provideUpdates(updates),
    provideInstallation(installation.store),
    provideBlindTests(blindTests.store),
    provideInsights(MOCK_INSIGHTS),
    provideRunLoad(MOCK_RUN_LOAD),
    provideLibrary(library.store),
    provideRunPlans(MOCK_RUN_PLANS),
    provideDemoControls(demo.store),
    provideRunDecisions(RUN_DECISIONS),
    provideManagers(managers.store),
  ];
}

const MOCK_PROJECT_DOCS = { projectDocs: PROJECT_DOCS };
const MOCK_RUN_PLANS = { planOf: mockPlanOf };
const RUN_DECISIONS = { journals: RUN_JOURNALS };

const DEFAULT_RUNS: Run[] = [...INITIAL_RUNS, ...MANAGER_BOT_RUNS, ...INITIAL_BLIND_RUNS];

export function PrototypeStoreProvider({ initialRuns = DEFAULT_RUNS, initialProjectClones = [], children }: PrototypeStoreProviderProps) {
  const slices = useMockSlices(initialRuns, initialProjectClones);
  return (
    <StoreProviders slices={slices}>
      <ChatDraftProvider>{children}</ChatDraftProvider>
    </StoreProviders>
  );
}
