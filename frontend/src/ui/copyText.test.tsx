import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CodeBlock } from './CodeBlock';
import { copyText } from './copyText';

let copied: string[];

function browserCopies(works: boolean) {
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    value: () => {
      const event = Object.assign(new Event('copy', { cancelable: true }), {
        clipboardData: { setData: (_: string, text: string) => copied.push(text) },
      });
      if (works) document.dispatchEvent(event);
      return works;
    },
  });
}

afterEach(() => {
  copied = [];
  Reflect.deleteProperty(document, 'execCommand');
  Reflect.deleteProperty(navigator, 'clipboard');
});

copied = [];

describe('copying without the clipboard of the browser, as over plain HTTP', () => {
  it('copies the exact text and leaves nothing behind in the page', async () => {
    browserCopies(true);
    const before = document.body.innerHTML;

    await expect(copyText('npm test\n  --all')).resolves.toBe(true);

    expect(copied).toEqual(['npm test\n  --all']);
    expect(document.body.innerHTML).toBe(before);
  });

  it('says "Copied" on a code block only when the text was copied', async () => {
    browserCopies(true);
    render(<CodeBlock code="ls -la" />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy code' }));

    expect(await screen.findByRole('button', { name: 'Copied' })).toBeVisible();
    expect(copied).toEqual(['ls -la']);
  });

  it('says that it could not copy, on a code block, when the browser refuses', async () => {
    browserCopies(false);
    render(<CodeBlock code="ls -la" />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy code' }));

    expect(await screen.findByRole('button', { name: 'Copy failed' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Copied' })).not.toBeInTheDocument();
  });
});

it('uses the clipboard of the browser where there is one', async () => {
  const writeText = vi.fn(() => Promise.resolve());
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });

  await expect(copyText('here')).resolves.toBe(true);

  expect(writeText).toHaveBeenCalledWith('here');
  expect(copied).toEqual([]);
});
