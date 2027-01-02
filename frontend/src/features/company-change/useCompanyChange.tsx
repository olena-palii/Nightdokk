import { useState, type ReactNode } from 'react';
import { anotherCompany } from '@/domain/leadSetup';
import { runModels, type RunModelId } from '@/domain/types';
import { Button, Dialog } from '@/ui';

const companyOf = (model: RunModelId) => runModels[model].provider.replace(/^./, (first) => first.toUpperCase());

export function useCompanyChange<Next extends { model: RunModelId }>(
  model: RunModelId,
  who: 'lead' | 'manager',
  apply: (next: Next) => void,
): { change: (next: Next) => void; question: ReactNode } {
  const [asked, setAsked] = useState<Next | null>(null);
  const change = (next: Next) => (anotherCompany(model, next.model) ? setAsked(next) : apply(next));
  const close = () => setAsked(null);
  const question = asked ? (
    <Dialog
      open
      title={`Change from ${companyOf(model)} to ${companyOf(asked.model)}?`}
      onClose={close}
      footer={
        <>
          <Button size="sm" variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              apply(asked);
              close();
            }}>
            Change company
          </Button>
        </>
      }>
      <div className="space-y-2 text-style-body">
        <p>AI companies cannot open each other&apos;s conversations, so a new conversation starts in the same chat.</p>
        <p>The new {who} first reads its notes, the designs, the tasks and your last messages. You still see the old messages above.</p>
      </div>
    </Dialog>
  ) : null;
  return { change, question };
}
