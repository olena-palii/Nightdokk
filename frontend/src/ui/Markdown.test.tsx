import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Markdown } from './Markdown';

afterEach(() => {
  Reflect.deleteProperty(navigator, 'clipboard');
});

describe('Markdown', () => {
  it('marks the chosen lines, whether they are points, headings, table rows or text, and nothing else', () => {
    const text = '### Limits\n\nOne line\nand the next.\n\n- Point\n- Other point\n\n| Bank | Rate |\n| --- | --- |\n| A | 1 |\n| B | 2 |';
    const { container } = render(<Markdown marked={['### Limits', 'and the next.', '- Point', '| B | 2 |']}>{text}</Markdown>);
    const marked = [...container.querySelectorAll('.marked-line')].map((line) => line.textContent.trim());
    expect(marked).toEqual(['Limits', 'One line\nand the next.', 'Point', 'B2']);
  });

  it('shows lists, emphasis, inline code and links, and keeps raw HTML as text', () => {
    render(<Markdown>{'Keep **six** places:\n\n- `a.csv`\n- [docs](https://example.com)\n\n<img src=x onerror=alert(1)>'}</Markdown>);
    expect(screen.getByText('six').tagName).toBe('STRONG');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('a.csv').tagName).toBe('CODE');
    const link = screen.getByRole('link', { name: 'docs' });
    expect(link).toHaveAttribute('href', 'https://example.com');
    expect(link).toHaveAttribute('rel', 'noreferrer');
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
  });

  it('starts a new line where the text does only when asked, and leaves code alone', () => {
    const text = 'line 1\nline **2\nline** 3\n\n- point\n  goes on\n\n```\na\nb\n```';
    const { container, rerender } = render(<Markdown>{text}</Markdown>);
    expect(container.querySelectorAll('br')).toHaveLength(0);
    rerender(<Markdown keepLines>{text}</Markdown>);
    expect(container.querySelectorAll('p br')).toHaveLength(2);
    expect(container.querySelectorAll('li br')).toHaveLength(1);
    expect(container.querySelectorAll('pre br')).toHaveLength(0);
  });

  it('links the chosen words of a text, but never inside an address, a link or code', () => {
    const splitText = (text: string) =>
      text.split(/(run-1)/).map((part) => ({ text: part, href: part === 'run-1' ? 'https://runs.test/1' : null }));
    const text =
      'See **run-1**, https://example.com/run-1, [my run-1](https://example.com/mine) and ``run-1``.\n\n```sh\necho `run-1`\n```';
    render(<Markdown splitText={splitText}>{text}</Markdown>);
    expect(screen.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['run-1', 'https://runs.test/1'],
      ['https://example.com/run-1', 'https://example.com/run-1'],
      ['my run-1', 'https://example.com/mine'],
    ]);
    expect(screen.getByText('run-1', { selector: 'p > code' })).toBeVisible();
    expect(document.querySelector('pre')).toHaveTextContent('echo `run-1`');
  });

  it('shows a code block with its language and copies its code', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<Markdown>{'```ts\nconst a = 1;\n```'}</Markdown>);
    expect(screen.getByText('ts')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Copy code' }));
    expect(writeText).toHaveBeenCalledWith('const a = 1;');
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
    await waitFor(() => {
      expect(document.querySelector('pre')).toHaveTextContent('const a = 1;');
    });
  });

  it('strikes text through only between two tildes', () => {
    const { container } = render(<Markdown>{'It takes 5~10 minutes and 20~30 files. ~~Dropped~~'}</Markdown>);
    expect(container).toHaveTextContent('It takes 5~10 minutes and 20~30 files. Dropped');
    expect([...container.querySelectorAll('del')].map((struck) => struck.textContent)).toEqual(['Dropped']);
  });
});
