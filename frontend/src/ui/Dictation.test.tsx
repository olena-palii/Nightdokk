import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DictationButton, appendDictation } from './Dictation';
import { FloatingChat } from './FloatingChat';

class FakeRecognition {
  static last: FakeRecognition | null = null;
  continuous = false;
  interimResults = true;
  lang = '';
  onresult: ((event: { resultIndex: number; results: unknown }) => void) | null = null;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn(() => this.onend?.());
  abort = vi.fn();

  constructor() {
    FakeRecognition.last = this;
  }

  say(transcript: string, isFinal = true) {
    this.sayAtOnce([transcript], isFinal);
  }

  sayAtOnce(transcripts: readonly string[], isFinal = true) {
    const results = transcripts.map((transcript) => Object.assign([{ transcript }], { isFinal }));
    this.onresult?.({ resultIndex: 0, results });
  }
}

function DictatedField() {
  const [value, setValue] = useState('');
  return (
    <>
      <input value={value} readOnly />
      <DictationButton onText={(text) => setValue(appendDictation(value, text))} />
    </>
  );
}

function withSpeech() {
  vi.stubGlobal('webkitSpeechRecognition', FakeRecognition);
}

afterEach(() => {
  vi.unstubAllGlobals();
  FakeRecognition.last = null;
});

describe('appendDictation', () =>
  it('adds a phrase after the draft with one space', () => {
    expect(appendDictation('', ' fix the tests ')).toBe('fix the tests');
    expect(appendDictation('Please', 'fix the tests')).toBe('Please fix the tests');
    expect(appendDictation('Please  ', 'fix')).toBe('Please fix');
    expect(appendDictation('Please', '  ')).toBe('Please');
  }));

describe('DictationButton', () => {
  it('is disabled, with the reason, when the browser cannot dictate', () => {
    render(<DictationButton onText={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Dictation is not available in this browser' })).toBeDisabled();
  });

  it('starts, passes on finished phrases only, and stops', () => {
    withSpeech();
    const onText = vi.fn();
    render(<DictationButton onText={onText} />);

    fireEvent.click(screen.getByRole('button', { name: 'Start dictation' }));
    const recognition = FakeRecognition.last;
    expect(recognition?.start).toHaveBeenCalledOnce();
    expect(recognition?.continuous).toBe(true);
    expect(screen.getByRole('button', { name: 'Stop dictation' })).toHaveAttribute('aria-pressed', 'true');

    act(() => {
      recognition?.say('half a', false);
      recognition?.say('fix the tests');
    });
    expect(onText).toHaveBeenCalledExactlyOnceWith('fix the tests');

    fireEvent.click(screen.getByRole('button', { name: 'Stop dictation' }));
    expect(recognition?.stop).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Start dictation' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('keeps every phrase when several come before the field is drawn again', () => {
    withSpeech();
    render(<DictatedField />);
    fireEvent.click(screen.getByRole('button', { name: 'Start dictation' }));
    act(() => {
      FakeRecognition.last?.sayAtOnce(['use option B', 'for last quarter']);
      FakeRecognition.last?.say('and tell me');
    });
    expect(screen.getByRole('textbox')).toHaveValue('use option B for last quarter and tell me');
  });

  it('shows that it stopped when the browser ends dictation by itself', () => {
    withSpeech();
    render(<DictationButton onText={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start dictation' }));
    act(() => {
      FakeRecognition.last?.onerror?.();
    });
    expect(screen.getByRole('button', { name: 'Start dictation' })).toBeInTheDocument();
  });
});

describe('FloatingChat dictation', () =>
  it('writes dictated phrases into the chat input', () => {
    withSpeech();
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
        onSend={vi.fn()}
      />,
    );
    const input = screen.getByRole('textbox', { name: 'Message Boards Manager' });
    fireEvent.change(input, { target: { value: 'Please' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start dictation' }));
    act(() => {
      FakeRecognition.last?.say('archive the old board');
    });
    expect(input).toHaveValue('Please archive the old board');
  }));
