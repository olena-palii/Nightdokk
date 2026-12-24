import type { ComponentType } from 'react';
import { BadgesChipsPage, ButtonsPage, DialogsPanelsPage, FieldsPage, StageTrackPage, TabsMetersPage } from './pages/Controls';
import { AgentDetailGalleryPage, AgentsSkillsGalleryPage } from './pages/AgentsSkills';
import { BotManagersPage } from './pages/BotManagers';
import { NavigationTablesPage } from './pages/NavigationTables';
import {
  AgentStatesGalleryPage,
  AgentsGalleryPage,
  AttentionGalleryPage,
  BoardsGalleryPage,
  FullPageReviewGalleryPage,
  HeaderWidgetsPage,
  IssuesGalleryPage,
  KnowledgeGalleryPage,
  RunDetailGalleryPage,
  TimelineGalleryPage,
  SettingsGalleryPage,
  TaskCardsGalleryPage,
  TaskPlanningGalleryPage,
} from './pages/Features';
import { NotificationSoundsGalleryPage } from './pages/NotificationSounds';
import { DemoEventsGalleryPage } from './pages/DemoEvents';
import { ProjectHistoryGalleryPage } from './pages/ProjectHistory';
import { NewProjectGalleryPage } from './pages/NewProject';
import { ObsidianNotesGalleryPage } from './pages/ObsidianNotes';
import { InboxConvertGalleryPage } from './pages/InboxConvert';
import { StressGalleryPage } from './pages/Stress';
import { TaskKeysGalleryPage } from './pages/TaskKeys';
import { ColorsPage, TypographyPage } from './pages/Foundations';

export interface GalleryPage {
  id: string;
  label: string;
  component: ComponentType;
  hasOwnHeader?: boolean;
}

export interface GalleryGroup {
  title: string;
  items: GalleryPage[];
}

export const galleryGroups: GalleryGroup[] = [
  {
    title: 'Foundations',
    items: [
      { id: 'foundations/colors', label: 'Colors', component: ColorsPage },
      { id: 'foundations/typography', label: 'Typography', component: TypographyPage },
    ],
  },
  {
    title: 'Controls',
    items: [
      { id: 'controls/buttons', label: 'Buttons', component: ButtonsPage },
      { id: 'controls/badges-chips', label: 'Badges & Chips', component: BadgesChipsPage },
      { id: 'controls/stage-track', label: 'Stage Track', component: StageTrackPage },
      { id: 'controls/fields', label: 'Form Fields', component: FieldsPage },
      { id: 'controls/tabs-meters', label: 'Tabs & Meters', component: TabsMetersPage },
      { id: 'controls/dialogs-panels', label: 'Dialogs & Panels', component: DialogsPanelsPage },
      { id: 'controls/navigation-tables', label: 'Navigation & Tables', component: NavigationTablesPage },
      { id: 'controls/bot-managers', label: 'Bot Managers', component: BotManagersPage },
    ],
  },
  {
    title: 'Features (Standalone)',
    items: [
      { id: 'features/header-widgets', label: 'Header Widgets', component: HeaderWidgetsPage },
      { id: 'features/timeline', label: 'Run Timeline', component: TimelineGalleryPage },
      { id: 'features/run-detail', label: 'Run Detail', component: RunDetailGalleryPage },
      { id: 'features/full-page-review', label: 'Full-Page Review', component: FullPageReviewGalleryPage },
      { id: 'features/attention', label: 'Attention Center', component: AttentionGalleryPage, hasOwnHeader: true },
      { id: 'features/agents', label: 'Agents', component: AgentsGalleryPage, hasOwnHeader: true },
      { id: 'features/agent-states', label: 'Agent States', component: AgentStatesGalleryPage, hasOwnHeader: true },
      { id: 'features/agents-skills', label: 'Agents & Skills', component: AgentsSkillsGalleryPage, hasOwnHeader: true },
      { id: 'features/agent-detail', label: 'Agent Detail', component: AgentDetailGalleryPage, hasOwnHeader: true },
      { id: 'features/boards', label: 'Boards', component: BoardsGalleryPage, hasOwnHeader: true },
      { id: 'features/task-cards', label: 'Task Cards', component: TaskCardsGalleryPage },
      { id: 'features/task-planning', label: 'Task Planning', component: TaskPlanningGalleryPage },
      { id: 'features/task-keys', label: 'Keys, Priority & Dependencies', component: TaskKeysGalleryPage },
      { id: 'features/knowledge', label: 'Knowledge', component: KnowledgeGalleryPage, hasOwnHeader: true },
      { id: 'features/issues', label: 'Issues', component: IssuesGalleryPage, hasOwnHeader: true },
      { id: 'features/notification-sounds', label: 'Notification Sounds', component: NotificationSoundsGalleryPage },
      { id: 'features/demo-events', label: 'Demo Events', component: DemoEventsGalleryPage },
      { id: 'features/new-project', label: 'New Project', component: NewProjectGalleryPage },
      { id: 'features/project-history', label: 'Project History', component: ProjectHistoryGalleryPage },
      { id: 'features/obsidian-notes', label: 'Obsidian Notes', component: ObsidianNotesGalleryPage },
      { id: 'features/inbox-convert', label: 'Inbox Conversion', component: InboxConvertGalleryPage },
      { id: 'features/stress', label: 'Stress & High-Cardinality', component: StressGalleryPage },
      { id: 'features/settings', label: 'Settings', component: SettingsGalleryPage, hasOwnHeader: true },
    ],
  },
];

const allPages: GalleryPage[] = galleryGroups.flatMap((group) => group.items);
const firstPage = allPages[0];
if (!firstPage) {
  throw new Error('Gallery registry must contain at least one page');
}

export const defaultGalleryPage: GalleryPage = firstPage;

export function findGalleryPage(id: string): GalleryPage | undefined {
  return allPages.find((page) => page.id === id);
}
