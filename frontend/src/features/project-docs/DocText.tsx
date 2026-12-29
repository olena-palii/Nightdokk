import { linkedDoc, type ProjectDoc } from '@/domain/projectDocs';
import { RecordLink } from '@/features/linked-text/LinkedText';
import { DocumentSheet, DocumentText, type RenderLink } from '@/ui';

interface DocTextProps {
  doc: ProjectDoc;
  docs: readonly ProjectDoc[];
  projectId: string;
}

export function DocText({ doc, docs, projectId }: DocTextProps) {
  const renderLink: RenderLink = (href, children) => {
    const target = linkedDoc(docs, doc.path, href);
    return target ? <RecordLink to={{ page: 'docs', projectId, path: target.path }}>{children}</RecordLink> : undefined;
  };
  return (
    <DocumentSheet fileName={doc.path}>
      <DocumentText renderLink={renderLink}>{doc.text}</DocumentText>
    </DocumentSheet>
  );
}
