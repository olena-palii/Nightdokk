import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { SettingsView } from './SettingsView';

function renderSettingsView() {
  return render(
    <PrototypeStoreProvider>
      <SettingsView />
    </PrototypeStoreProvider>,
  );
}

describe('SettingsView', () => {
  beforeEach(() => window.localStorage.clear());

  it('opens on General, the first of its tabs', () => {
    renderSettingsView();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'General',
      'Run Limits',
      'Sounds',
      'Remote access',
      'Accounts',
      'Models',
      'Update',
    ]);
    expect(screen.getByRole('tab', { name: 'General' })).toHaveAttribute('aria-selected', 'true');
  });

  it('saves a typed run limit when you leave the field, with Undo', () => {
    renderSettingsView();
    fireEvent.click(screen.getByRole('tab', { name: 'Run Limits' }));
    expect(screen.getByRole('heading', { name: 'Run limits' })).toBeInTheDocument();
    const rounds = screen.getByRole('spinbutton', { name: /Rounds per run/ });
    expect(rounds).toHaveAttribute('aria-valuenow', '7');
    expect(screen.getByRole('spinbutton', { name: /Tokens per run/ })).toHaveValue('2\u00A0000\u00A0000');
    expect(screen.getByRole('button', { name: 'Reset to defaults' })).toBeDisabled();

    fireEvent.change(rounds, { target: { value: '12' } });
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    fireEvent.blur(rounds);
    expect(rounds).toHaveAttribute('aria-valuenow', '12');
    expect(screen.getByRole('status')).toHaveTextContent('Rounds per run saved: 12 rounds');

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(rounds).toHaveAttribute('aria-valuenow', '7');
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it("resets the limits to their defaults from the panel's last row", () => {
    renderSettingsView();
    fireEvent.click(screen.getByRole('tab', { name: 'Run Limits' }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase Budget per run' }));
    expect(screen.getByRole('status')).toHaveTextContent('Budget per run saved: $5.5');
    fireEvent.click(screen.getByRole('button', { name: 'Reset to defaults' }));
    expect(screen.getByRole('spinbutton', { name: /Budget per run/ })).toHaveAttribute('aria-valuenow', '5');
    expect(screen.getByRole('status')).toHaveTextContent('Run limits reset to defaults');
    expect(screen.getByText('Defaults: 7 rounds, $5, 2 000 000 tokens, 30 min')).toBeInTheDocument();
  });

  it('tells you the sounds were saved', () => {
    renderSettingsView();
    fireEvent.click(screen.getByRole('tab', { name: /Sounds/ }));
    fireEvent.click(screen.getByRole('switch', { name: 'Notification sounds' }));
    expect(screen.getByText('Notification sounds turned off')).toBeInTheDocument();
  });
});
