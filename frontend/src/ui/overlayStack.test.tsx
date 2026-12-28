import { fireEvent, render } from '@testing-library/react';
import { Activity } from 'react';
import { expect, it } from 'vitest';
import { useOverlay } from './overlayStack';

function Overlay({ name, log, open = true, atBottom }: { name: string; log: string[]; open?: boolean; atBottom?: boolean }) {
  useOverlay(open, () => log.push(name), { atBottom });
  return null;
}

const escape = () => fireEvent.keyDown(document.body, { key: 'Escape' });

it('gives Escape only to the overlay opened last, and to the next one when that closes', () => {
  const log: string[] = [];
  const first = render(<Overlay name="first" log={log} />);
  const second = render(<Overlay name="second" log={log} />);
  escape();
  expect(log).toEqual(['second']);
  second.rerender(<Overlay name="second" log={log} open={false} />);
  escape();
  expect(log).toEqual(['second', 'first']);
  first.unmount();
  escape();
  expect(log).toEqual(['second', 'first']);
});

it('keeps the order when an overlay below renders again, and then calls its new handler', () => {
  const log: string[] = [];
  const below = render(<Overlay name="below" log={log} />);
  const above = render(<Overlay name="above" log={log} />);
  below.rerender(<Overlay name="below, rendered again" log={log} />);
  escape();
  above.unmount();
  escape();
  expect(log).toEqual(['above', 'below, rendered again']);
});

it('puts a mode of the page under everything, also when it starts last', () => {
  const log: string[] = [];
  render(<Overlay name="chat" log={log} />);
  render(<Overlay name="page mode" log={log} atBottom />);
  escape();
  expect(log).toEqual(['chat']);
});

it('leaves out the overlays of a hidden page, and keeps their order when the page is shown again', () => {
  const log: string[] = [];
  const page = (mode: 'visible' | 'hidden', openAbove = true) => (
    <Activity mode={mode}>
      <Overlay name="opened last" log={log} open={openAbove} />
      <Overlay name="opened first" log={log} />
    </Activity>
  );
  render(<Overlay name="other page" log={log} />);
  const { rerender } = render(page('visible', false));
  rerender(page('visible'));
  rerender(page('hidden'));
  escape();
  rerender(page('visible'));
  escape();
  expect(log).toEqual(['other page', 'opened last']);
});

it('leaves out a key that a field has already used', () => {
  const log: string[] = [];
  render(<Overlay name="dialog" log={log} />);
  const field = document.body.appendChild(document.createElement('input'));
  field.addEventListener('keydown', (event) => event.preventDefault(), { once: true });
  fireEvent.keyDown(field, { key: 'Escape' });
  expect(log).toEqual([]);
  fireEvent.keyDown(field, { key: 'Escape' });
  expect(log).toEqual(['dialog']);
  field.remove();
});
