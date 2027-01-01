import { useUnsentText } from '@/features/unsent-text/useUnsentText';
import { QuickCaptureForm, type QuickCaptureFormProps } from './QuickCaptureForm';

export function KeptCaptureForm(props: Omit<QuickCaptureFormProps, 'draft'>) {
  return <QuickCaptureForm {...props} draft={useUnsentText('inbox')} />;
}
