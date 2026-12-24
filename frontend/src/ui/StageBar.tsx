import { Glyph, isGlyphName } from './Glyph';
import { ReturnMark, StateMark } from './StateMark';
import { describeStage, stageTone, type StageTrackItem } from './StageTrack';
import type { StageBoxState } from './stageStates';

export function RunSignal({ state, label }: { state: StageBoxState; label: string }) {
  return (
    <span className="run-signal" data-phase={state}>
      <StateMark state={state} />
      <span>{label}</span>
    </span>
  );
}

function StageGlyph({ id, size }: { id: string; size: number }) {
  return isGlyphName(id) ? <Glyph name={id} size={size} /> : null;
}

export function StageNames({ items }: { items: readonly { id: string; shortLabel: string }[] }) {
  return (
    <div className="rail-names">
      <span className="sr-only">{items.map((item) => item.shortLabel).join(' ')}</span>
      {items.map((item) => (
        <span aria-hidden key={item.id}>
          <StageGlyph id={item.id} size={14} />
          {item.shortLabel}
        </span>
      ))}
    </div>
  );
}

export interface StageBarProps {
  items: readonly StageTrackItem[];
  commit?: string;
  icons?: boolean;
}

export function StageBar({ items, commit, icons = false }: StageBarProps) {
  return (
    <div role="img" aria-label={'Stages. ' + items.map(describeStage).join('; ')} className="shift-rail">
      <StageNames items={items} />
      <div className="rail-marks">
        {items.map((item) => {
          const state = stageTone(item);
          const title = item.id === 'work' && state === 'done' && commit ? 'Commit ' + commit : describeStage(item);
          return (
            <span key={item.id} title={title} data-phase={state}>
              {icons && <StageGlyph id={item.id} size={16} />}
              <i />
              {state === 'not_started' ? null : <StateMark state={state} size={10} />}
              {item.returns ? (
                <b className="rail-returns">
                  <ReturnMark />
                  {item.returns}
                </b>
              ) : null}
            </span>
          );
        })}
      </div>
    </div>
  );
}
