import local from '../frontend/eslint-no-comments.js';

export default [{ files: ['scripts/**/*.mjs'], plugins: { local }, rules: { 'local/no-comments': 'error' } }];
