import { expect, it } from 'vitest';
import {
  fallbackModels,
  minutesUntil,
  movedItem,
  nearestEffort,
  resolveModel,
  withBlockList,
  withoutProject,
  type ModelSettings,
} from './models';

const settings: ModelSettings = {
  blocks: {
    runs: { all: ['claude-opus', 'gpt-astra'], projects: { orbit: ['claude-sonnet', 'gpt-sol'] } },
    managers: { all: ['claude-haiku'], projects: {} },
    lead: { all: ['claude-opus'], projects: {} },
  },
  replacements: [{ id: 'one', models: ['claude-haiku', 'gpt-luna'] }],
};

it('takes the default of the block and project, and that of all projects where the project has none', () => {
  expect(resolveModel('default', settings, 'runs')).toBe('claude-opus');
  expect(resolveModel('default', settings, 'runs', 'orbit')).toBe('claude-sonnet');
  expect(resolveModel('default', settings, 'runs', 'other')).toBe('claude-opus');
  expect(resolveModel('default', settings, 'managers', 'orbit')).toBe('claude-haiku');
  expect(resolveModel('gpt-sol', settings, 'runs', 'orbit')).toBe('gpt-sol');
});

it('tries the replacement row first and then the default, each model once', () => {
  expect(fallbackModels('claude-haiku', settings, 'runs', 'orbit')).toEqual(['gpt-luna', 'claude-sonnet', 'gpt-sol']);
  expect(fallbackModels('gpt-astra', settings, 'runs')).toEqual(['claude-opus']);
});

it('takes the effort the new model has that is nearest to the old one', () => {
  expect(nearestEffort('max', ['low', 'medium', 'high', 'xhigh'])).toBe('xhigh');
  expect(nearestEffort('low', ['medium', 'high'])).toBe('medium');
});

it('reads how many minutes a reset is away', () => {
  expect(minutesUntil('24m')).toBe(24);
  expect(minutesUntil('1h 42m')).toBe(102);
  expect(minutesUntil('4d 02h')).toBe(5880);
  expect(minutesUntil('soon')).toBeUndefined();
});

it('moves an item to its new place and keeps the others in order', () => {
  expect(movedItem(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
  expect(movedItem(['a', 'b', 'c'], 2, -1)).toEqual(['c', 'a', 'b']);
  expect(movedItem(['a'], 3, 0)).toEqual(['a']);
});

it('keeps one model in a block, and adds and removes the row of a project', () => {
  expect(withBlockList(settings, 'lead', null, [])).toBe(settings);
  const added = withBlockList(settings, 'lead', 'orbit', ['gpt-sol']);
  expect(added.blocks.lead.projects).toEqual({ orbit: ['gpt-sol'] });
  expect(withoutProject(added, 'lead', 'orbit').blocks.lead.projects).toEqual({});
});
