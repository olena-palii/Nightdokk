import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { playSound } from './playSound';
import { SoundSettingsPanel } from './SoundSettingsPanel';

vi.mock('./playSound', () => ({ playSound: vi.fn(() => Promise.resolve(true)) }));

describe('SoundSettingsPanel', () => {
  beforeEach(() => {
    vi.mocked(playSound).mockClear();
    render(
      <PrototypeStoreProvider>
        <SoundSettingsPanel />
      </PrototypeStoreProvider>,
    );
  });

  it('previews a sound at the chosen volume', () => {
    const slider = screen.getByRole('slider', { name: 'Volume' });
    fireEvent.change(slider, { target: { value: '25' } });
    fireEvent.pointerUp(slider);
    expect(screen.getByText('25%')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Play sound: Ready for review' }));
    expect(playSound).toHaveBeenCalledExactlyOnceWith('ready', 0.25);
  });

  it('says that previews still work while sounds are off', () => {
    const toggle = screen.getByRole('switch', { name: 'Notification sounds' });
    fireEvent.click(toggle);
    expect(toggle).not.toBeChecked();
    expect(screen.getByText('Sounds are off. You can still play a preview.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Play sound: Low limit' }));
    expect(playSound).toHaveBeenCalledExactlyOnceWith('limit', 0.6);
  });

  it('tells you when the browser could not play the preview', async () => {
    vi.mocked(playSound).mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: 'Play sound: New request' }));
    expect(await screen.findByText(/The sound could not play/)).toBeInTheDocument();
  });
});
