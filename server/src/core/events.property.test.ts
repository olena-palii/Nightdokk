import fc from 'fast-check';
import { expect, it } from 'vitest';
import { ID, NOW } from '../test/samples.ts';
import { DomainEvent } from './events.ts';
import { create } from './model.ts';

it('event payload limit counts utf8 bytes', () => {
  const characters = fc.constantFrom(['x', 1] as const, ['é', 2] as const, ['€', 3] as const, ['🙂', 4] as const);
  fc.assert(
    fc.property(characters, fc.integer({ min: 0, max: 8300 }), ([character, bytes], length) => {
      const payload_json = character.repeat(length);
      const make = () => create(DomainEvent, { id: 1, session_id: ID, kind: 'tool_call', payload_json, created_at: NOW });
      if (bytes * length <= 8192) expect(make().payload_json).toBe(payload_json);
      else expect(make).toThrow('8192');
    }),
  );
});
