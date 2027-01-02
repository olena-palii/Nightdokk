import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { stubObjectUrls } from '@/test/objectUrls';
import { Dialog } from './Dialog';
import { FloatingChat, type FloatingChatMessage, type FloatingChatQuickAction } from './FloatingChat';
import { ManagerDockContext } from './ManagerDock';

function renderChat(messages: FloatingChatMessage[] = [], onSend = vi.fn(), quickActions: FloatingChatQuickAction[] = []) {
  render(
    <FloatingChat
      title="Agents Manager"
      subtitle="19 agents"
      quickActions={quickActions}
      welcome="Hi"
      messages={messages}
      inputLabel="Ask Agents Manager"
      inputPlaceholder="Ask…"
      defaultOpen
      onSend={onSend}
    />,
  );
  return onSend;
}

describe('FloatingChat', () => {
  it('puts a suggestion into the field, so you can change it before you send it', () => {
    const onSend = renderChat([], vi.fn(), [
      { label: 'Plan', prompt: 'Where are we?' },
      { label: 'Costs', prompt: 'What does it cost?' },
    ]);
    const field = screen.getByRole('textbox', { name: 'Ask Agents Manager' });
    fireEvent.click(screen.getByRole('button', { name: 'Plan' }));
    fireEvent.click(screen.getByRole('button', { name: 'Costs' }));
    expect(field).toHaveValue('What does it cost?');
    expect(field).toHaveFocus();
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: 'In euros' } });
    fireEvent.click(screen.getByRole('button', { name: 'Plan' }));
    expect(field).toHaveValue('In euros\nWhere are we?');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(onSend).toHaveBeenCalledWith('In euros\nWhere are we?', []);
  });

  it('shows what woke the manager, with a link, and keeps it in the export', () => {
    renderChat([
      {
        id: 'w',
        sender: 'system',
        text: 'Woken at 09:14 · 2 things happened',
        events: [{ text: 'run-7 asks a question', href: '#/run/run-7' }, { text: 'Every morning: read' }],
      },
    ]);
    expect(screen.getByText('Woken at 09:14 · 2 things happened')).toBeVisible();
    expect(screen.getByRole('link', { name: 'run-7 asks a question' })).toHaveAttribute('href', '#/run/run-7');
    expect(screen.getByText('Every morning: read')).toBeVisible();
    const exported = screen.getByRole('link', { name: 'Export the conversation as Markdown' }).getAttribute('href') ?? '';
    expect(decodeURIComponent(exported)).toContain('Woken at 09:14 · 2 things happened\n\n- run-7 asks a question\n- Every morning: read');
  });

  it('closes on Escape and gives the focus back to its launcher', () => {
    renderChat();
    expect(screen.getByRole('dialog', { name: 'Agents Manager' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Open Agents Manager' })).toHaveFocus();
  });

  it('leaves Escape to a modal dialog that is open above it', () => {
    renderChat();
    const onClose = vi.fn();
    render(
      <Dialog open title="Above" onClose={onClose}>
        Body
      </Dialog>,
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('dialog', { name: 'Agents Manager' })).toBeInTheDocument();
  });

  it('keeps the launcher in the footer slot and floats the chat window above it', () => {
    const launcher = document.body.appendChild(document.createElement('div'));
    const props = {
      title: 'Agents Manager',
      subtitle: '19 agents',
      quickActions: [],
      welcome: 'Hi',
      messages: [],
      inputLabel: 'Ask Agents Manager',
      inputPlaceholder: 'Ask…',
      onSend: vi.fn(),
    } as const;
    render(
      <ManagerDockContext value={{ launcher }}>
        <FloatingChat {...props} />
      </ManagerDockContext>,
    );
    const opener = within(launcher).getByRole('button', { name: 'Open Agents Manager' });
    fireEvent.click(opener);
    expect(screen.getByRole('dialog', { name: 'Agents Manager' })).toBeInTheDocument();
    expect(opener).toHaveAttribute('aria-expanded', 'true');
    launcher.remove();
  });

  it('resizes from its corner and keeps the size when it is closed and opened again', () => {
    window.sessionStorage.clear();
    renderChat();
    const dialog = () => screen.getByRole('dialog', { name: 'Agents Manager' });
    const before = Number.parseInt(dialog().style.width, 10);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Resize Agents Manager' }), { key: 'ArrowLeft' });
    const after = Number.parseInt(dialog().style.width, 10);
    expect(after).toBeGreaterThan(before);
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Open Agents Manager' }));
    expect(Number.parseInt(dialog().style.width, 10)).toBe(after);
  });

  it('takes the full screen and returns to the size it had', () => {
    window.sessionStorage.clear();
    renderChat();
    const size = () => {
      const { width, height } = screen.getByRole('dialog', { name: 'Agents Manager' }).style;
      return [width, height];
    };
    const button = () => screen.getByRole('button', { name: 'Full screen for Agents Manager' });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Resize Agents Manager' }), { key: 'ArrowRight' });
    const before = size();
    fireEvent.click(button());
    expect(size()).toEqual([`${String(window.innerWidth - 16)}px`, `${String(window.innerHeight - 16)}px`]);
    expect(button()).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(button());
    expect(size()).toEqual(before);
    expect(button()).toHaveAttribute('aria-pressed', 'false');
  });

  it("sends pasted files with the message, as an agent's chat does", () => {
    stubObjectUrls();
    const onSend = renderChat();
    const input = screen.getByRole('textbox', { name: 'Ask Agents Manager' });
    const file = new File(['x'], 'notes.png', { type: 'image/png' });
    fireEvent.paste(input, { clipboardData: { files: [file] } });
    expect(screen.getByRole('button', { name: 'Remove notes.png' })).toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'Look at this' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSend).toHaveBeenCalledWith('Look at this', [file]);
    expect(screen.queryByRole('button', { name: 'Remove notes.png' })).toBeNull();
  });

  it('shows who wrote each message and when, and exports the conversation as Markdown', () => {
    renderChat([
      { id: 'u1', sender: 'user', text: 'What needs me?', at: '14:05' },
      { id: 'a1', sender: 'assistant', text: '**run-105** waits for you.', at: '14:05' },
    ]);
    const log = screen.getByRole('log', { name: 'Conversation' });
    expect(log).toHaveTextContent('You14:05What needs me?');
    expect(log).toHaveTextContent('Agents Manager14:05run-105 waits for you.');
    expect(within(log).getByText('run-105').tagName).toBe('STRONG');
    expect(log).not.toHaveTextContent('**run-105**');
    const exportLink = screen.getByRole('link', { name: 'Export the conversation as Markdown' });
    const exported = decodeURIComponent(exportLink.getAttribute('href') ?? '');
    expect(exported).toContain('**You** · 14:05\n\nWhat needs me?');
    expect(exported).toContain('**Agents Manager** · 14:05\n\n**run-105** waits for you.');
  });
});
