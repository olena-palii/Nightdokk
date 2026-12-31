import type { Approver, Manager } from '@/domain/managers';
import { Part } from '@/features/page-part/Part';
import { ChoiceChips } from '@/features/review-cost-parts/ChoiceChips';
import { useManagersStore } from '@/store/managers';

const APPROVERS: Record<Approver, { label: string; means: string }> = {
  you: { label: 'Always you', means: 'Every finished run waits for you.' },
  auto: { label: 'Auto', means: 'The manager approves what is safe, and leaves you the rest with the reason.' },
  manager: { label: 'Always the manager', means: 'The manager decides about every finished run, and leaves none to you.' },
};
const OPTIONS = (Object.keys(APPROVERS) as Approver[]).map((value) => ({ value, label: APPROVERS[value].label }));
const TITLE = 'Who approves finished work';

export function ApproverPart({ manager }: { manager: Manager }) {
  const { setApprover } = useManagersStore();
  return (
    <Part title={TITLE}>
      <ChoiceChips label={TITLE} options={OPTIONS} value={manager.approver} onChange={(approver) => setApprover(manager.id, approver)} />
      <p className="text-style-caption">{APPROVERS[manager.approver].means}</p>
    </Part>
  );
}
