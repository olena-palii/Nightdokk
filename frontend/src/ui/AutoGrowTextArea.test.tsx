import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutoGrowTextArea } from './AutoGrowTextArea';
import { FloatingChat } from './FloatingChat';

const LINE = 20;

beforeEach(() => {
  vi.spyOn(HTMLTextAreaElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLTextAreaElement) {
    return Math.max(this.rows, this.value.split('\n').length) * LINE;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

function Field({ maxRows, rows }: { maxRows?: number; rows?: number }) {
  const [value, setValue] = useState('');
  return (
    <AutoGrowTextArea
      aria-label="Message"
      value={value}
      maxRows={maxRows}
      rows={rows}
      style={{ lineHeight: `${String(LINE)}px`, padding: 0, borderWidth: 0 }}
      onChange={(event) => setValue(event.target.value)}
    />
  );
}

describe('AutoGrowTextArea', () => {
  it('starts as one line and grows with each line written', () => {
    render(<Field />);
    const input = screen.getByRole('textbox', { name: 'Message' });
    expect(input).toHaveStyle({ height: '20px', overflowY: 'hidden', resize: 'none' });
    fireEvent.change(input, { target: { value: 'one\ntwo\nthree' } });
    expect(input).toHaveStyle({ height: '60px', overflowY: 'hidden' });
  });

  it('opens to more rows before anything is written', () => {
    const { rerender } = render(<Field rows={1} />);
    const input = screen.getByRole('textbox', { name: 'Message' });
    expect(input).toHaveStyle({ height: '20px' });
    rerender(<Field rows={3} />);
    expect(input).toHaveStyle({ height: '60px' });
  });

  it('stops growing at its last row and scrolls instead', () => {
    render(<Field maxRows={4} />);
    const input = screen.getByRole('textbox', { name: 'Message' });
    fireEvent.change(input, { target: { value: Array.from({ length: 9 }, (_, i) => `line ${String(i)}`).join('\n') } });
    expect(input).toHaveStyle({ height: '80px', overflowY: 'auto' });
  });
});

describe('FloatingChat input', () =>
  it('sends with Enter and starts a new line with Shift+Enter', () => {
    const onSend = vi.fn();
    render(
      <FloatingChat
        title="Boards Manager"
        subtitle="Organises boards"
        quickActions={[]}
        welcome="Hi"
        messages={[]}
        inputLabel="Message Boards Manager"
        inputPlaceholder="Ask…"
        defaultOpen
        onSend={onSend}
      />,
    );
    const input = screen.getByRole('textbox', { name: 'Message Boards Manager' });
    fireEvent.change(input, { target: { value: 'Archive the old board' } });
    expect(fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })).toBe(true);
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSend).toHaveBeenCalledWith('Archive the old board', []);
  }));
