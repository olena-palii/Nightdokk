import { useCallback, useEffect, useLayoutEffect, useRef, type Ref } from 'react';
import { TextArea, type TextAreaProps } from './Input';
import { rowsThatFit } from './visibleArea';

export interface AutoGrowTextAreaProps extends TextAreaProps {
  maxRows?: number;
}

function px(value: string): number {
  return Number.parseFloat(value) || 0;
}

function fitHeight(element: HTMLTextAreaElement, maxRows: number) {
  const style = getComputedStyle(element);
  const lineHeight = px(style.lineHeight) || px(style.fontSize) * 1.5;
  const borders = px(style.borderTopWidth) + px(style.borderBottomWidth);
  const padding = px(style.paddingTop) + px(style.paddingBottom);
  const maxHeight = lineHeight * rowsThatFit(maxRows, lineHeight) + padding + borders;
  element.style.height = 'auto';
  const needed = element.scrollHeight + borders;
  element.style.height = `${String(Math.min(needed, maxHeight))}px`;
  element.style.overflowY = needed > maxHeight ? 'auto' : 'hidden';
}

export function AutoGrowTextArea({ maxRows = 10, rows = 1, className, ref, value, style, ...rest }: AutoGrowTextAreaProps) {
  const element = useRef<HTMLTextAreaElement | null>(null);
  const setRef = useCallback(
    (node: HTMLTextAreaElement | null) => {
      element.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) (ref as { current: HTMLTextAreaElement | null }).current = node;
    },
    [ref],
  ) as Ref<HTMLTextAreaElement>;

  useLayoutEffect(() => {
    if (element.current) fitHeight(element.current, maxRows);
  }, [value, maxRows, rows]);

  useEffect(() => {
    const refit = () => {
      if (element.current) fitHeight(element.current, maxRows);
    };
    const seen = window.visualViewport;
    window.addEventListener('resize', refit);
    seen?.addEventListener('resize', refit);
    return () => {
      window.removeEventListener('resize', refit);
      seen?.removeEventListener('resize', refit);
    };
  }, [maxRows]);

  return <TextArea ref={setRef} rows={rows} value={value} className={className} style={{ ...style, resize: 'none' }} {...rest} />;
}
