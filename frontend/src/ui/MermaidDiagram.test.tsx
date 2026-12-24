import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Markdown } from './Markdown';

const render_ = vi.fn<(id: string, code: string) => Promise<{ svg: string }>>();
vi.mock('mermaid', () => ({ default: { initialize: vi.fn(), render: (id: string, code: string) => render_(id, code) } }));

describe('Mermaid diagrams in Markdown', () => {
  it('draws a ```mermaid block as a diagram', async () => {
    render_.mockResolvedValue({ svg: '<svg data-testid="drawn"></svg>' });
    render(<Markdown>{'Before\n\n```mermaid\nflowchart LR\n  A --> B\n```'}</Markdown>);
    expect(screen.getByRole('status')).toHaveTextContent('Drawing the diagram…');
    expect(screen.queryByText(/flowchart LR/)).toBeNull();
    expect(await screen.findByRole('img', { name: 'Diagram' })).toBeInTheDocument();
    expect(screen.getByTestId('drawn')).toBeInTheDocument();
    expect(render_).toHaveBeenCalledWith(expect.stringMatching(/^mermaid-/), 'flowchart LR\n  A --> B');
  });

  it('keeps the text of a diagram it cannot draw, and says why', async () => {
    render_.mockRejectedValue(new Error('Parse error on line 1'));
    render(<Markdown>{'```mermaid\nnot a diagram\n```'}</Markdown>);
    expect(await screen.findByRole('alert')).toHaveTextContent('The diagram could not be drawn: Parse error on line 1');
    expect(screen.getByText('not a diagram')).toBeInTheDocument();
  });
});
