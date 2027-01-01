import { Check, Copy, X } from 'lucide-react';
import { useEffect, useState, type CSSProperties } from 'react';
import { copyText } from './copyText';
import { cx, focusRing } from './cx';
import { Panel } from './Panel';

interface Token {
  content: string;
  style?: CSSProperties;
}

async function highlight(code: string, language: string): Promise<Token[][]> {
  const { codeToTokens, bundledLanguages, createCssVariablesTheme } = await import('shiki');
  const lang = language in bundledLanguages ? language : 'text';
  const { tokens } = await codeToTokens(code, {
    lang: lang as keyof typeof bundledLanguages,
    theme: createCssVariablesTheme({ name: 'tokens' }),
  });
  return tokens.map((line) => line.map((token) => ({ content: token.content, style: { color: token.color } })));
}

function useHighlight(code: string, language: string) {
  const [colored, setColored] = useState<{ code: string; language: string; tokens: Token[][] } | null>(null);
  useEffect(() => {
    let current = true;
    highlight(code, language).then(
      (result) => {
        if (current) setColored({ code, language, tokens: result });
      },
      () => {},
    );
    return () => {
      current = false;
    };
  }, [code, language]);
  return colored?.code === code && colored.language === language ? colored.tokens : null;
}

const COPY_LOOKS = {
  ready: { label: 'Copy code', Icon: Copy },
  copied: { label: 'Copied', Icon: Check },
  failed: { label: 'Copy failed', Icon: X },
} as const;

function CopyButton({ text }: { text: string }) {
  const [result, setResult] = useState<keyof typeof COPY_LOOKS>('ready');
  useEffect(() => {
    if (result === 'ready') return;
    const timer = setTimeout(() => setResult('ready'), 2000);
    return () => clearTimeout(timer);
  }, [result]);
  const { label, Icon } = COPY_LOOKS[result];
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-live="polite"
      onClick={() => void copyText(text).then((done) => setResult(done ? 'copied' : 'failed'))}
      className={cx('p-1 rounded-control text-text-muted hover:bg-hover hover:text-heading cursor-pointer', focusRing)}>
      <Icon size={14} aria-hidden />
    </button>
  );
}

export function CodeBlock({ code, language = 'text' }: { code: string; language?: string }) {
  const tokens = useHighlight(code, language);
  return (
    <Panel className="my-2 overflow-hidden bg-surface-muted">
      <div className="flex items-center justify-between border-b border-divider px-2.5 py-1">
        <span className="text-style-caption">{language}</span>
        <CopyButton text={code} />
      </div>
      <pre className="overflow-x-auto px-3 py-2 text-style-code" data-highlighted={tokens ? 'true' : 'false'}>
        <code>
          {tokens
            ? tokens.map((line, row) => (
                <span key={row} className="block">
                  {line.map((token, column) => (
                    <span key={column} className="shiki-token" style={token.style}>
                      {token.content}
                    </span>
                  ))}
                  {line.length === 0 ? '\n' : null}
                </span>
              ))
            : code}
        </code>
      </pre>
    </Panel>
  );
}
