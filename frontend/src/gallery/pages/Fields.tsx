import { useState } from 'react';
import {
  AutoGrowTextArea,
  DocumentSheet,
  DocumentText,
  Button,
  ColorDot,
  Input,
  MultiSelect,
  NumberField,
  SaveNoticeProvider,
  Select,
  TextArea,
  useSaveNotice,
} from '@/ui';
import { DictationButton, appendDictation } from '@/ui/Dictation';
import { Example, Section } from '@/gallery/chrome';

function NumberFieldExamples() {
  const [tokens, setTokens] = useState(2_000_000);
  const [budget, setBudget] = useState(5);
  return (
    <SaveNoticeProvider>
      <NumberFieldRow tokens={tokens} budget={budget} setTokens={setTokens} setBudget={setBudget} />
    </SaveNoticeProvider>
  );
}

function NumberFieldRow({
  tokens,
  budget,
  setTokens,
  setBudget,
}: {
  tokens: number;
  budget: number;
  setTokens: (value: number) => void;
  setBudget: (value: number) => void;
}) {
  const notifySaved = useSaveNotice();
  const saveTokens = (value: number) => {
    const before = tokens;
    setTokens(value);
    notifySaved({ key: 'tokens', message: `Gallery tokens saved: ${String(value)}`, undo: () => setTokens(before) });
  };
  return (
    <Section title="Number field and save notice" className="items-end">
      <Example title="Grouped, with units and steps">
        <NumberField
          aria-label="Gallery tokens"
          label="Gallery tokens"
          value={tokens}
          min={10_000}
          step={100_000}
          suffix="tokens"
          onChange={saveTokens}
          className="w-52"
        />
      </Example>
      <Example title="Decimals and a prefix">
        <NumberField
          aria-label="Gallery budget"
          label="Gallery budget"
          value={budget}
          min={0.5}
          step={0.5}
          prefix="$"
          onChange={setBudget}
          className="w-40"
        />
      </Example>
    </Section>
  );
}

export function FieldsPage() {
  const [text, setText] = useState('Check token contrast in dark mode');
  const [provider, setProvider] = useState<'claude' | 'codex' | 'antigravity'>('claude');
  const [areas, setAreas] = useState(['data', 'ui']);
  const [project, setProject] = useState('nightdokk');
  const [dictated, setDictated] = useState('');
  const [chat, setChat] = useState('');

  return (
    <div className="flex flex-col gap-6">
      <Section title="Inputs & Select" className="items-end">
        <Example title="Text input">
          <Input aria-label="Gallery input" value={text} onChange={(event) => setText(event.target.value)} className="w-64" />
        </Example>
        <Example title="Select">
          <Select
            aria-label="Provider"
            value={provider}
            onChange={setProvider}
            options={[
              { value: 'claude', label: 'Claude', tag: 'Default' },
              { value: 'codex', label: 'Codex' },
              { value: 'antigravity', label: 'Antigravity' },
            ]}
          />
        </Example>
        <Example title="Select with a dot">
          <Select
            aria-label="Project"
            value={project}
            onChange={setProject}
            className="w-44"
            options={[
              { value: 'nightdokk', label: 'Nightdokk', icon: <ColorDot /> },
              { value: 'grand-capital', label: 'GrandCapital', icon: <ColorDot color="var(--color-review)" /> },
            ]}
          />
        </Example>
        <Example title="Several values">
          <MultiSelect
            aria-label="Area"
            anyLabel="Any area"
            values={areas}
            onChange={setAreas}
            className="w-40"
            options={['data', 'infra', 'ui'].map((value) => ({ value, label: value }))}
          />
        </Example>
      </Section>

      <NumberFieldExamples />

      <Section title="Textarea" className="flex-col items-stretch">
        <Example title="Prompt / reply">
          <TextArea aria-label="Gallery textarea" rows={3} defaultValue="Run full check suite before opening PR." />
        </Example>
        <Example title="Chat input (grows to 10 lines)">
          <AutoGrowTextArea
            aria-label="Gallery chat input"
            value={chat}
            onChange={(event) => setChat(event.target.value)}
            placeholder="Write several lines…"
          />
        </Example>
      </Section>

      <Section title="Document" className="flex-col items-stretch">
        <Example title="A file the user reads and edits">
          <DocumentSheet
            fileName="reviewer.md"
            actions={
              <Button size="sm" variant="secondary">
                Edit
              </Button>
            }>
            <DocumentText>
              {'Review changed behavior.\n\n## Report\n\n- Put the most severe finding first.\n- Leave out style.'}
            </DocumentText>
          </DocumentSheet>
        </Example>
      </Section>

      <Section title="Dictation" className="items-end">
        <Example title="Dictate into a chat input">
          <div className="flex items-center gap-2">
            <Input
              aria-label="Gallery dictation input"
              value={dictated}
              onChange={(event) => setDictated(event.target.value)}
              placeholder="Start dictation and speak…"
              className="w-72"
            />
            <DictationButton onText={(spoken) => setDictated((current) => appendDictation(current, spoken))} />
          </div>
        </Example>
      </Section>
    </div>
  );
}
