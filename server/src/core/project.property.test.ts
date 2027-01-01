import fc from 'fast-check';
import { expect, it } from 'vitest';
import { ID, NOW } from '../test/samples.ts';
import { create } from './model.ts';
import { ConfigSnapshot, Project, sha256Of } from './project.ts';

it('snapshot digest must match its payload', () => {
  const texts = fc.tuple(fc.string({ unit: 'grapheme' }), fc.string(), fc.boolean());
  fc.assert(
    fc.property(texts, ([payload_json, another, isSame]) => {
      const other = isSame ? payload_json : another;
      const make = () => create(ConfigSnapshot, { id: ID, kind: 'session', sha256: sha256Of(other), payload_json, created_at: NOW });
      if (payload_json === other) expect(make().payload_json).toBe(payload_json);
      else expect(make).toThrow('sha256 does not match payload_json digest');
    }),
  );
});

it('one folder has one path, however it was typed', () => {
  const names = fc.array(fc.constantFrom('a', 'b c', '..'), { minLength: 1, maxLength: 4 });
  fc.assert(
    fc.property(names, fc.constantFrom('/', '//', '/./'), fc.constantFrom('', '/', '/.'), (parts, between, end) => {
      const project = create(Project, { id: ID, name: 'nightdokk', repo_path: `/${parts.join(between)}${end}`, created_at: NOW });
      expect(project.repo_path).toBe(`/${parts.join('/')}`);
    }),
  );
});
