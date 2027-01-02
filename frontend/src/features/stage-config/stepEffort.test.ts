import { describe, expect, it } from 'vitest';
import { effortOptions, withModel } from './stepEffort';

describe('effortOptions', () => {
  it('offers only the levels the model supports', () => {
    expect(effortOptions('claude-sonnet').map((option) => option.value)).toEqual(['low', 'medium', 'high', 'xhigh', 'max']);
    expect(effortOptions('gpt-sol').map((option) => option.value)).toEqual(['low', 'medium', 'high', 'xhigh']);
  });

  it('labels each level for people', () =>
    expect(effortOptions('gemini-neon').find((option) => option.value === 'xhigh')?.label).toBe('Extra high'));
});

describe('withModel', () => {
  it('keeps the effort when the new model supports it', () =>
    expect(withModel({ model: 'claude-opus', effort: 'high' }, 'gpt-sol', 'gpt-sol')).toEqual({ model: 'gpt-sol', effort: 'high' }));

  it("sets the model's default when the new model does not support the effort", () =>
    expect(withModel({ model: 'claude-opus', effort: 'max' }, 'gpt-sol', 'gpt-sol')).toEqual({ model: 'gpt-sol', effort: 'medium' }));
});
