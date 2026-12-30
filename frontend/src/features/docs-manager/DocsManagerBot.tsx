import { useManagerChat } from '@/features/manager-chat/useManagerChat';
import { useOpenDocs, type DocAddress } from '@/features/project-docs/useOpenDocs';
import { FloatingChat } from '@/ui';
import { docsReply } from './docsReplies';

export function DocsManagerBot({ address }: { address: DocAddress }) {
  const { docs, doc, branch } = useOpenDocs(address);
  const chat = useManagerChat(false, (prompt) => docsReply(prompt, { docs, doc, branch: branch?.name ?? null }));
  const file = doc?.path ?? 'the documents';
  return (
    <FloatingChat
      {...chat}
      quickActions={[
        ...chat.quickActions,
        { label: 'Summarize', prompt: 'Summarize this document' },
        ...(branch ? [{ label: 'What changed?', prompt: 'What changed on this branch?' }] : []),
        { label: 'Change it', prompt: 'Change this document: ' },
      ]}
      welcome={
        <>
          Ask me about <strong>{file}</strong>. I do not edit it myself: an agent changes it in a pull request.
        </>
      }
      inputPlaceholder={`Ask about ${file}…`}
    />
  );
}
