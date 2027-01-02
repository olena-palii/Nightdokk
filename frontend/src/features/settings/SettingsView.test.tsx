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
    const rounds = screen.getByRole('spinbutton', { name: /Max rounds/ });
    expect(rounds).toHaveAttribute('aria-valuenow', '7');
    expect(screen.getByRole('spinbutton', { name: /Max tokens/ })).toHaveValue('3\u00A0000\u00A0000');
    expect(screen.getByRole('button', { name: 'Reset to defaults' })).toBeDisabled();

    fireEvent.change(rounds, { target: { value: '12' } });
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    fireEvent.blur(rounds);
    expect(rounds).toHaveAttribute('aria-valuenow', '12');
    expect(screen.getByRole('status')).toHaveTextContent('Max rounds saved: 12 rounds');

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(rounds).toHaveAttribute('aria-valuenow', '7');
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it("resets the limits to their defaults from the panel's last row", () => {
    renderSettingsView();
    fireEvent.click(screen.getByRole('tab', { name: 'Run Limits' }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase Max time' }));
    expect(screen.getByRole('status')).toHaveTextContent('Max time saved: 4 hours');
    fireEvent.click(screen.getByRole('button', { name: 'Reset to defaults' }));
    expect(screen.getByRole('spinbutton', { name: /Max time/ })).toHaveAttribute('aria-valuenow', '3');
    expect(screen.getByRole('status')).toHaveTextContent('Run limits reset to defaults');
    expect(screen.getByText('Defaults: 7 rounds, 3 000 000 tokens, 3 hours, 30 min')).toBeInTheDocument();
  });

  it('tells you the sounds were saved', () => {
    renderSettingsView();
    fireEvent.click(screen.getByRole('tab', { name: /Sounds/ }));
    fireEvent.click(screen.getByRole('switch', { name: 'Notification sounds' }));
    expect(screen.getByText('Notification sounds turned off')).toBeInTheDocument();
  });
});
