import fc from 'fast-check';
import { expect, it } from 'vitest';
import { create, InvalidDataError } from './model.ts';
import { parseProfile, RunProfile } from './runProfile.ts';

const names = fc.string({ unit: 'binary', minLength: 1 });
const profiles = fc
  .record({ name: names, provider: names, mode: names, agent: names, prompt: names, needs_approval: fc.boolean() })
  .map((fields) => create(RunProfile, { version: 2, ...fields }));

function graphOf({ name, provider, mode, agent, prompt, needs_approval }: RunProfile, isDefault: boolean, after: string): string {
  const chosen = { provider, mode };
  const nothing = { provider: null, mode: null };
  const step = {
    id: 'last',
    agent,
    prompt,
    needs_graphics: false,
    human_gate: needs_approval,
    max_retries: null,
    on_success: after,
    on_failure: 'first',
    ...(isDefault ? nothing : chosen),
  };
  return JSON.stringify({
    version: 1,
    name,
    description: '',
    defaults: { ...(isDefault ? chosen : nothing), max_retries: 2 },
    steps: [{ ...step, id: 'first', on_success: 'last', prompt: 'Plan it.' }, step],
  });
}

it('a stored profile is read as it was saved', () => {
  fc.assert(
    fc.property(profiles, names, (profile, stepId) => {
      expect(profile.version).toBe(2);
      expect(parseProfile(JSON.stringify(profile), stepId)).toEqual(profile);
    }),
  );
});

it('the last step of an older workflow is read as a profile', () => {
  fc.assert(
    fc.property(profiles, fc.boolean(), (profile, isDefault) => {
      expect(parseProfile(graphOf(profile, isDefault, 'done'), 'last')).toEqual(profile);
    }),
  );
});

it('a step that another one follows is refused', () => {
  fc.assert(
    fc.property(profiles, fc.constantFrom('first', 'last'), (profile, stepId) => {
      expect(() => parseProfile(graphOf(profile, true, 'first'), stepId)).toThrow(
        `Step '${stepId}' is followed by another step, and Nightdokk no longer runs workflows of several steps`,
      );
    }),
  );
});

it('a step that the workflow does not have is refused', () => {
  fc.assert(
    fc.property(profiles, (profile) => {
      expect(() => parseProfile(graphOf(profile, true, 'done'), 'other')).toThrow("The workflow has no step 'other'");
    }),
  );
});

it('a profile of another version is refused', () => {
  fc.assert(
    fc.property(profiles, fc.option(fc.maxSafeInteger().filter((version) => version !== 2)), (profile, version) => {
      const text = JSON.stringify({ ...profile, version: version ?? undefined });
      expect(() => parseProfile(text, 'implement')).toThrow(InvalidDataError);
    }),
  );
});

it('an older step without an AI anywhere is refused', () => {
  const step = { id: 'implement', agent: 'coder', prompt: 'Do it.' };
  const read = (defaults: object) => parseProfile(JSON.stringify({ version: 1, name: 'Old', steps: [step], ...defaults }), 'implement');
  expect(() => read({})).toThrow(InvalidDataError);
  expect(read({ defaults: { provider: 'codex', mode: 'autonomous' } })).toEqual({
    version: 2,
    name: 'Old',
    provider: 'codex',
    mode: 'autonomous',
    agent: 'coder',
    prompt: 'Do it.',
    needs_approval: false,
  });
});
