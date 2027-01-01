import fc from 'fast-check';
import { expect, it } from 'vitest';
import { ID, NOW } from '../test/samples.ts';
import { Artifact } from './artifact.ts';
import { create } from './model.ts';

it('artifact path stays inside its folder', () => {
  const parts = fc.array(fc.constantFrom('a', '.', '..', 'b c'), { minLength: 1, maxLength: 5 });
  fc.assert(
    fc.property(fc.boolean(), parts, (isAbsolute, names) => {
      const relative_path = (isAbsolute ? '/' : '') + names.join('/');
      const fields = {
        id: ID,
        session_id: ID,
        direction: 'agent_output',
        mime_type: 'text/plain',
        size_bytes: 0,
        created_at: NOW,
      } as const;
      const make = () => create(Artifact, { ...fields, relative_path });
      if (isAbsolute || names.includes('..')) expect(make).toThrow("relative_path must be relative and must not contain '..'");
      else expect(make().relative_path).toBe(relative_path);
    }),
  );
});
