import { MANAGER_LANGUAGES, type ManagerLanguage } from '@/domain/managers';
import { useManagersStore } from '@/store/managers';
import { Panel, Select } from '@/ui';

const LANGUAGES: readonly ManagerLanguage[] = ['en', 'uk'];
const OPTIONS = LANGUAGES.map((value) => ({ value, label: MANAGER_LANGUAGES[value].label }));

export function LanguagePanel() {
  const { language, setLanguage } = useManagersStore();
  return (
    <Panel as="section" padding="md" aria-label="Language" className="space-y-3">
      <div className="space-y-0.5">
        <h2 className="text-style-heading">Language</h2>
        <p className="text-style-caption">Every manager talks to you in it, whatever its profile. Dictation expects it first.</p>
      </div>
      <Select aria-label="Language of the managers" className="w-80 max-w-full" value={language} options={OPTIONS} onChange={setLanguage} />
    </Panel>
  );
}
