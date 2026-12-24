import { ShieldAlert, ShieldCheck, ShieldX } from 'lucide-react';
import { useState } from 'react';
import type { SessionOrigin, ToolCall } from '@/domain/types';
import { Button, Input } from '@/ui';

export type DecideCall = (callId: string, approved: boolean, reason?: string) => void;

const ORIGIN_LABEL: Record<Exclude<SessionOrigin, 'nightdokk'>, string> = {
  'claude-desktop': 'Claude Desktop',
  terminal: 'the terminal',
};

function RequestActions({ call, onDecide }: { call: ToolCall; onDecide: DecideCall }) {
  const [reason, setReason] = useState('');
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        aria-label="Reason for denying"
        placeholder="Why not? The agent reads this (optional)"
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        className="min-w-0 flex-1 py-1 text-style-caption"
      />
      <Button size="sm" onClick={() => onDecide(call.id, false, reason.trim() || undefined)}>
        Deny
      </Button>
      <Button size="sm" variant="primary" onClick={() => onDecide(call.id, true)}>
        Allow
      </Button>
    </div>
  );
}

export function ApprovalPrompt({
  call,
  command,
  onDecide,
  origin = 'nightdokk',
}: {
  call: ToolCall;
  command: string;
  onDecide?: DecideCall;
  origin?: SessionOrigin;
}) {
  if (call.status === 'awaiting_approval') {
    return (
      <div
        role="group"
        aria-label="Permission request"
        className="space-y-2 border rounded-panel border-attention/35 bg-attention-soft px-3 py-2">
        <p className="flex items-center gap-2 text-style-label text-attention-text">
          <ShieldAlert size={15} aria-hidden />
          The agent asks to run <code className="text-style-code">{command}</code>
        </p>
        {origin === 'nightdokk' && onDecide ? (
          <RequestActions call={call} onDecide={onDecide} />
        ) : (
          <p className="text-style-caption">
            Answer it in {origin === 'nightdokk' ? 'the session' : ORIGIN_LABEL[origin]}; Nightdokk only shows this session.
          </p>
        )}
      </div>
    );
  }
  if (!call.approval) return null;
  const { approved, reason } = call.approval;
  return (
    <p className="flex items-center gap-1.5 text-style-caption">
      {approved ? <ShieldCheck size={14} aria-hidden /> : <ShieldX size={14} aria-hidden />}
      {approved ? 'You allowed this.' : `You denied this${reason ? `: ${reason}` : '.'}`}
    </p>
  );
}
