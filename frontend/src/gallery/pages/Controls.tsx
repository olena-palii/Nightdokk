import { Archive, Ban, Check, Pin } from 'lucide-react';
import { useState } from 'react';
import {
  ActionMenu,
  ChartMark,
  AutoGrowTextArea,
  DocumentSheet,
  DocumentText,
  BackRow,
  Badge,
  Button,
  Carousel,
  Chip,
  CountBadge,
  ColorDot,
  ComparisonBars,
  Dialog,
  EmptyState,
  FileDropZone,
  TitledPanel,
  Input,
  Meter,
  MultiSelect,
  SwipeCompare,
  NumberField,
  PageHeader,
  Panel,
  SaveNoticeProvider,
  SegmentedMeter,
  Select,
  QrCode,
  Switch,
  Tabs,
  TagList,
  TextArea,
  useSaveNotice,
  type StatusTone,
} from '@/ui';
import { DictationButton, appendDictation } from '@/ui/Dictation';
import { priorities } from '@/domain/priority';
import { PriorityBadge } from '@/features/priority-badge/PriorityBadge';
import { Example, Section } from '@/gallery/chrome';
import { DetailsOverList } from './DetailsOverList';
import { FilterChipsSection } from './FilterChips';

export function ButtonsPage() {
  return (
    <div className="flex flex-col gap-6">
      <Section title="Variants">
        <Example title="Primary">
          <Button variant="primary">Send reply</Button>
        </Example>
        <Example title="Success">
          <Button variant="success">Approve &amp; merge</Button>
        </Example>
        <Example title="Secondary">
          <Button variant="secondary">Inspect diff</Button>
        </Example>
        <Example title="Ghost">
          <Button variant="ghost">Dismiss</Button>
        </Example>
        <Example title="Action menu">
          <ActionMenu
            label="Example actions"
            items={[
              { id: 'pin', label: 'Pin', icon: Pin, onSelect: () => {} },
              { id: 'archived', label: 'Archived', icon: Archive, count: 2, onSelect: () => {} },
            ]}
          />
        </Example>
        <Example title="Danger">
          <Button variant="danger">Remove all devices</Button>
        </Example>
      </Section>

      <Section title="Back">
        <Example title="Back to the previous page">
          <BackRow destination="Agents" onBack={() => {}} />
        </Example>
      </Section>

      <Section title="Sizes & States">
        <Example title="Small">
          <Button variant="primary" size="sm">
            Delegate
          </Button>
        </Example>
        <Example title="Disabled">
          <Button variant="primary" disabled>
            Offline node
          </Button>
        </Example>
      </Section>
    </div>
  );
}

const LABELS: { tone: StatusTone; color: string; samples: readonly string[] }[] = [
  { tone: 'attention', color: 'Orange', samples: ['Decision', 'Ready to judge', '2 since'] },
  { tone: 'danger', color: 'Red', samples: ['Failed', 'Removed'] },
  { tone: 'done', color: 'Green', samples: ['Approved', 'Current', 'Live'] },
  { tone: 'run', color: 'Blue', samples: ['Focused', 'Running'] },
  { tone: 'review', color: 'Purple', samples: ['Awaiting your review', 'Open'] },
  { tone: 'limit', color: 'Limit', samples: ['Paused', 'Budget limit'] },
  { tone: 'quiet', color: 'Gray', samples: ['NEW', '5 to check', 'Dirty'] },
];

const SAMPLE_TAGS = ['ui-tokens', 'sqlite', 'architecture'];

export function BadgesChipsPage() {
  const [tags, setTags] = useState(SAMPLE_TAGS);
  const [selected, setSelected] = useState(true);
  const [switchOn, setSwitchOn] = useState(true);
  const [switchOff, setSwitchOff] = useState(false);
  return (
    <div className="flex flex-col gap-6">
      <Section title="QR code">
        <QrCode text="https://example.com" label="Example QR code" className="w-40" />
      </Section>
      <Section title="Switches">
        <Example title="Enabled">
          <Switch aria-label="Enabled switch" checked={switchOn} onCheckedChange={setSwitchOn} />
        </Example>
        <Example title="Disabled (off)">
          <Switch aria-label="Off switch" checked={switchOff} onCheckedChange={setSwitchOff} />
        </Example>
      </Section>

      <Section title="Status badges">
        {LABELS.map(({ tone, color, samples }) => (
          <Example key={tone} title={color}>
            <div className="flex flex-wrap items-center gap-1.5">
              {samples.map((sample) => (
                <Badge key={sample} tone={tone}>
                  {sample}
                </Badge>
              ))}
              <CountBadge count={3} tone={tone} />
            </div>
          </Example>
        ))}
        <Example title="Priorities">
          <div className="flex flex-wrap items-center gap-1.5">
            {priorities.map((priority) => (
              <PriorityBadge key={priority} priority={priority} />
            ))}
          </div>
        </Example>
        <Example title="With an icon">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone="done" icon={Check}>
              Expected
            </Badge>
            <Badge tone="danger" icon={Ban}>
              Not expected
            </Badge>
          </div>
        </Example>
      </Section>

      <Section title="Project chips">
        <Chip selected={selected} leading={<ColorDot />} onClick={() => setSelected(!selected)}>
          Nightdokk
        </Chip>
        <Chip selected={false} leading={<ColorDot color="var(--color-review)" />}>
          GrandCapital
        </Chip>
      </Section>

      <Section title="Tags">
        <TagList tags={tags} onRemove={(tag) => setTags(tags.filter((value) => value !== tag))} />
        {tags.length < SAMPLE_TAGS.length && (
          <Button size="sm" variant="ghost" onClick={() => setTags(SAMPLE_TAGS)}>
            Restore tags
          </Button>
        )}
      </Section>
    </div>
  );
}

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
      <Example title="A refused change">
        <Button onClick={() => notifySaved({ key: 'refused', message: 'ND-8 waits for ND-7.', refused: true })}>Move a blocked task</Button>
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

export function TabsMetersPage() {
  const [tab, setTab] = useState<'requests' | 'ready' | 'inbox'>('requests');
  return (
    <div className="flex flex-col gap-6">
      <Section title="Tabs" className="flex-col items-stretch">
        <Panel>
          <div className="px-3 pt-1">
            <Tabs
              label="Gallery tabs"
              value={tab}
              onChange={setTab}
              tabs={[
                { id: 'requests', label: 'Requests', count: 2 },
                { id: 'ready', label: 'Ready', count: 1 },
                { id: 'inbox', label: 'Inbox', count: 4 },
              ]}
            />
          </div>
          <div className="p-4 text-style-body">Active tab: {tab}</div>
        </Panel>
      </Section>

      <FilterChipsSection />

      <Section title="Carousel" className="flex-col items-stretch">
        <Carousel
          itemsName="profiles"
          minItemWidth={224}
          heading={<h3 className="text-style-heading">Profiles</h3>}
          items={['Standard', 'Low cost', 'Double review', 'Docs only', 'Night', 'Security', 'Prototype', 'Release'].map((name) => ({
            key: name,
            content: <Panel padding="sm">{name}</Panel>,
          }))}
        />
      </Section>

      <Section title="Comparison bars" className="flex-col items-stretch">
        <Panel padding="md" className="max-w-xl">
          <ComparisonBars
            formatValue={(value) => `${String(value)}k`}
            bars={[
              { label: 'v1', value: 84 },
              { label: 'v2', value: 61, highlighted: true },
              { label: 'v3', value: 0 },
            ]}
          />
        </Panel>
      </Section>

      <Section title="Chart mark" className="items-end">
        <ChartMark
          title="PR #12"
          facts={[[['Reviews', '2']], [['Tokens', '84k']]]}
          header={{ text: '120 lines changed', content: '120 lines changed' }}
          className="flex h-24 w-9 items-end">
          <span className="chart-lead h-full w-full" />
        </ChartMark>
      </Section>

      <DetailsOverList />

      <Section title="Meters" className="grid grid-cols-1 gap-4 @lg:grid-cols-2">
        <Example title="Context usage (42%)">
          <Meter value={42} label="Context usage" tone="accent" />
        </Example>
        <Example title="Quota warning (85%)">
          <Meter value={85} label="Quota warning" tone="warn" />
        </Example>
        <Example title="Limit reached (100%)">
          <Meter value={100} label="Limit reached" tone="danger" />
        </Example>
        <Example title="Completion (100%)">
          <Meter value={100} label="Completion" tone="success" />
        </Example>
        <Example title="Board status breakdown" className="@lg:col-span-2">
          <SegmentedMeter
            label="Sprint status breakdown"
            total={10}
            valueNow={30}
            segments={[
              { id: 'done', label: 'Done', count: 3, tone: 'progress-done' },
              { id: 'review', label: 'Review', count: 2, tone: 'progress-review' },
              { id: 'doing', label: 'Doing', count: 2, tone: 'progress-doing' },
              { id: 'ready', label: 'Ready', count: 1, tone: 'progress-ready' },
            ]}
          />
        </Example>
      </Section>
    </div>
  );
}

export function DialogsPanelsPage() {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-6">
      <Section title="Page header & Panel" className="flex-col items-stretch">
        <Panel padding="md">
          <PageHeader
            title="Example Page"
            subtitle="Consistent header with action slot."
            actions={
              <Button variant="primary" onClick={() => setOpen(true)}>
                Open dialog
              </Button>
            }
          />
          <EmptyState>No items match the current filter.</EmptyState>
        </Panel>
        <TitledPanel title="Panel with a title">
          <p className="text-style-body px-4 py-3">Content under the title.</p>
        </TitledPanel>
        <TitledPanel title="Panel with a value" aside={<span className="text-style-code">a91b893</span>}>
          <p className="text-style-body px-4 py-3">The value is on the right of the title.</p>
        </TitledPanel>
      </Section>

      <Section title="Drop zone for files" className="flex-col items-stretch">
        <FileDropZone inputLabel="Example files" onFiles={() => undefined} />
        <FileDropZone compact inputLabel="More example files" onFiles={() => undefined} />
      </Section>

      <Section title="Before and after slider" className="flex-col items-stretch">
        <SwipeCompare
          label="Gallery comparison"
          before={
            <div className="bg-surface-elevated p-6 text-style-body">
              <p>First old line</p>
              <p>Second old line</p>
              <p>Last old line</p>
            </div>
          }
          after={<div className="bg-surface-elevated p-6 text-right text-style-body">New text</div>}
        />
      </Section>

      <Dialog
        open={open}
        title="Confirm action"
        onClose={() => setOpen(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => setOpen(false)}>
              Confirm
            </Button>
          </>
        }>
        <p className="text-style-body">Modal dialog using centralized surface, border, and overlay tokens.</p>
      </Dialog>
    </div>
  );
}
