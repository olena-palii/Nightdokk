import { Mic, MicOff } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Button, type ButtonSize } from './Button';

interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { resultIndex: number; results: SpeechRecognitionResultList }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type RecognitionConstructor = new () => Recognition;

function recognitionConstructor(): RecognitionConstructor | undefined {
  if (typeof window === 'undefined') return undefined;
  const speech = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return speech.SpeechRecognition ?? speech.webkitSpeechRecognition;
}

export function appendDictation(draft: string, text: string): string {
  const spoken = text.trim();
  if (!spoken) return draft;
  return draft.trim() ? `${draft.trimEnd()} ${spoken}` : spoken;
}

export const DictationLanguageContext = createContext<string | null>(null);

function useDictation(onText: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const recognition = useRef<Recognition | null>(null);
  const latestOnText = useRef(onText);
  latestOnText.current = onText;
  const language = useContext(DictationLanguageContext);
  const supported = recognitionConstructor() !== undefined;

  const stop = useCallback(() => {
    recognition.current?.stop();
  }, []);

  const start = useCallback(() => {
    const Constructor = recognitionConstructor();
    if (!Constructor || recognition.current) return;
    const next = new Constructor();
    next.continuous = true;
    next.interimResults = false;
    next.lang = language ?? navigator.language;
    next.onresult = (event) => {
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        const spoken = result?.isFinal ? result[0]?.transcript : undefined;
        if (spoken !== undefined) flushSync(() => latestOnText.current(spoken));
      }
    };
    next.onend = () => {
      recognition.current = null;
      setListening(false);
    };
    next.onerror = next.onend;
    recognition.current = next;
    next.start();
    setListening(true);
  }, [language]);

  useEffect(() => () => recognition.current?.abort(), []);

  return { supported, listening, start, stop };
}

interface DictationButtonProps {
  onText: (text: string) => void;
  size?: ButtonSize;
}

export function DictationButton({ onText, size = 'sm' }: DictationButtonProps) {
  const { supported, listening, start, stop } = useDictation(onText);
  const label = !supported ? 'Dictation is not available in this browser' : listening ? 'Stop dictation' : 'Start dictation';

  return (
    <Button
      size={size}
      variant={listening ? 'primary' : 'ghost'}
      aria-label={label}
      aria-pressed={supported ? listening : undefined}
      title={label}
      disabled={!supported}
      onClick={listening ? stop : start}
      className="shrink-0">
      {listening ? <MicOff size={14} aria-hidden /> : <Mic size={14} aria-hidden />}
      {listening ? <span className="animate-pulse">Listening…</span> : null}
    </Button>
  );
}
