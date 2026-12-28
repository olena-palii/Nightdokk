import { Check, Copy } from 'lucide-react';
import { useEffect, useState, type CSSProperties } from 'react';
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

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <button
      type="button"
      aria-label={copied ? 'Copied' : 'Copy code'}
      title={copied ? 'Copied' : 'Copy code'}
      onClick={() => {
        void navigator.clipboard.writeText(text).then(
          () => setCopied(true),
          () => undefined,
        );
      }}
      className={cx('p-1 rounded-control text-text-muted hover:bg-hover hover:text-heading cursor-pointer', focusRing)}>
      {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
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
