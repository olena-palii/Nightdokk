import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { QuickCaptureForm } from './QuickCaptureForm';

describe('QuickCaptureForm', () => {
  it('submits trimmed text and clears the input', () => {
    const onCapture = vi.fn();
    render(<QuickCaptureForm onCapture={onCapture} />);

    const input = screen.getByLabelText('Capture to inbox');
    fireEvent.change(input, { target: { value: '  Investigate flaky test  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save to inbox' }));
    expect(screen.getByRole('status')).toHaveTextContent('Saved to inbox');

    expect(onCapture).toHaveBeenCalledWith('Investigate flaky test', []);
    expect(input).toHaveValue('');
  });

  it('saves a pasted screenshot alone, and leaves other files out', () => {
    const onCapture = vi.fn();
    render(<QuickCaptureForm onCapture={onCapture} />);
    const input = screen.getByLabelText('Capture to inbox');
    const shot = new File(['png'], 'screenshot.png', { type: 'image/png' });
    const text = new File(['notes'], 'notes.txt', { type: 'text/plain' });
    fireEvent.paste(input, { clipboardData: { files: [shot, text] } });
    expect(screen.getByRole('button', { name: 'Remove 1 picture' })).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'Save to inbox' }));
    expect(onCapture).toHaveBeenCalledWith('', [shot]);
    expect(screen.queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument();
  });
});
