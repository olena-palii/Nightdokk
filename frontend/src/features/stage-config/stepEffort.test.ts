import { describe, expect, it } from 'vitest';
import { effortOptions, withModel } from './stepEffort';

describe('effortOptions', () => {
  it('offers only the levels the model supports', () => {
    expect(effortOptions('claude-sonnet-5-5').map((option) => option.value)).toEqual(['low', 'medium', 'high', 'xhigh', 'max']);
    expect(effortOptions('gpt-6.2-sol').map((option) => option.value)).toEqual(['low', 'medium', 'high', 'xhigh']);
  });

  it('labels each level for people', () =>
    expect(effortOptions('gemini-4-neon').find((option) => option.value === 'xhigh')?.label).toBe('Extra high'));
});

describe('withModel', () => {
  it('keeps the effort when the new model supports it', () =>
    expect(withModel({ model: 'claude-opus-5-5', effort: 'high' }, 'gpt-6.2-sol')).toEqual({ model: 'gpt-6.2-sol', effort: 'high' }));

  it("sets the model's default when the new model does not support the effort", () =>
    expect(withModel({ model: 'claude-opus-5-5', effort: 'max' }, 'gpt-6.2-sol')).toEqual({ model: 'gpt-6.2-sol', effort: 'medium' }));
});
