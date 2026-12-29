import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { StoreProviders } from '@/store/createSlice';
import { provideProjectDocs } from '@/store/projectDocs';
import { ProjectDocsView } from './ProjectDocsView';

it('says that a project has no documents, instead of missing one that nobody asked for', () => {
  render(
    <PrototypeStoreProvider>
      <StoreProviders slices={[provideProjectDocs({ projectDocs: [] })]}>
        <ProjectDocsView address={{ projectId: 'nightdokk', branch: null, path: null }} onOpen={() => {}} />
      </StoreProviders>
    </PrototypeStoreProvider>,
  );
  expect(screen.getByText('This project has no documents yet.')).toBeInTheDocument();
});
