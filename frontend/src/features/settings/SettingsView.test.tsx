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

  it('updates a project marker', () => {
    renderSettingsView();
    fireEvent.click(screen.getByRole('tab', { name: /Project Colors/ }));

    expect(screen.getByRole('heading', { name: 'Project Colors' })).toBeInTheDocument();

    const selector = screen.getByRole('combobox', { name: 'Nightdokk color' });
    expect(selector).toHaveTextContent('Automatic');

    fireEvent.click(selector);
    fireEvent.click(screen.getByRole('option', { name: 'Mint' }));
    expect(selector).toHaveTextContent('Mint');
  });

  it('opens on run limits and saves a typed limit when you leave the field, with Undo', () => {
    renderSettingsView();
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
    fireEvent.click(screen.getByRole('button', { name: 'Increase Budget per run' }));
    expect(screen.getByRole('status')).toHaveTextContent('Budget per run saved: $5.5');
    fireEvent.click(screen.getByRole('button', { name: 'Reset to defaults' }));
    expect(screen.getByRole('spinbutton', { name: /Budget per run/ })).toHaveAttribute('aria-valuenow', '5');
    expect(screen.getByRole('status')).toHaveTextContent('Run limits reset to defaults');
    expect(screen.getByText('Defaults: 7 rounds, $5, 2 000 000 tokens')).toBeInTheDocument();
  });

  it("tells you a project's colors and the sounds were saved", () => {
    renderSettingsView();
    fireEvent.click(screen.getByRole('tab', { name: /Project Colors/ }));
    fireEvent.click(screen.getByRole('combobox', { name: 'Nightdokk color' }));
    fireEvent.click(screen.getByRole('option', { name: 'Mint' }));
    expect(screen.getByRole('status')).toHaveTextContent('Nightdokk colors saved: Mint');

    fireEvent.click(screen.getByRole('tab', { name: /Sounds/ }));
    fireEvent.click(screen.getByRole('switch', { name: 'Notification sounds' }));
    expect(screen.getByText('Notification sounds turned off')).toBeInTheDocument();
  });
});
