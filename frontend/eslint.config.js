import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import security from 'eslint-plugin-security';
import sonarjs from 'eslint-plugin-sonarjs';
import sql from 'eslint-plugin-sql';
import globals from 'globals';
import local from './eslint-no-comments.js';
import prettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';

const noParentImports = {
  regex: '(^|/)\\.\\.(/|$)',
  message: 'Import from outside the current folder with the @/ alias.',
};

const newId = {
  object: 'crypto',
  property: 'randomUUID',
  message: 'Use newId from @/domain/newId: a page without HTTPS has no randomUUID.',
};

const SCREEN_SIZE = ['innerWidth', 'innerHeight', 'outerWidth', 'outerHeight', 'matchMedia', 'visualViewport', 'screen'];
const FOLLOWS_SCREEN_SIZE = [
  'src/ui/useMediaQuery.ts',
  'src/ui/visibleArea.ts',
  'src/ui/keyboardRoom.ts',
  'src/ui/AutoGrowTextArea.tsx',
  'src/features/appearance/appearance.ts',
];
const screenSizeMessage = 'Use useMediaQuery from @/ui: a size read once is wrong after the window is resized or the device is turned.';

const testRules = {
  classes: {
    selector: 'CallExpression[callee.property.name="toHaveClass"]',
    message: 'Test observable behavior or semantic attributes instead of Tailwind CSS classes.',
  },
  snapshots: {
    selector: 'CallExpression[callee.property.name="toMatchSnapshot"]',
    message: 'Full-DOM snapshots are banned; assert observable behavior instead.',
  },
  styles: {
    selector: 'CallExpression[callee.property.name="toHaveStyle"]',
    message: 'Assert the state the user sees, not pixels or colors; jsdom has no layout, so check sizes in Playwright.',
  },
  testIds: {
    selector: 'CallExpression[callee.property.name=/^(get|query|find)(All)?ByTestId$/]',
    message: 'Find the element by its role and accessible name; if it has none, give it one.',
  },
  positions: {
    selector: "MemberExpression[computed=true][property.type='Literal'][object.callee.property.name=/^(get|query|find)AllBy/]",
    message: 'Find the one element by its role and name instead of its position in a list.',
  },
  moduleMocks: {
    selector: 'CallExpression[callee.object.name="vi"][callee.property.name=/^(do)?[mM]ock$/]',
    message: 'Test files share their loaded modules, so a module mock works only in a file named *.mocked.test.tsx.',
  },
};

const MAY_MOCK_MODULES = { 'src/**/*.mocked.test.tsx': ['moduleMocks'] };

const TESTS_TO_FIX = {
  'src/ui/FloatingChat.test.tsx': ['styles'],
  'src/ui/AutoGrowTextArea.test.tsx': ['styles'],
  'src/ui/MermaidDiagram.mocked.test.tsx': ['testIds', 'moduleMocks'],
  'src/gallery/Gallery.test.tsx': ['testIds'],
  'src/features/inbox-card/InboxCard.test.tsx': ['testIds'],
  'src/features/agents/AgentsView.test.tsx': ['positions'],
  'src/features/library/Library.test.tsx': ['positions'],
  'src/features/statistics/Statistics.test.tsx': ['positions'],
  'src/features/boards/BoardOverflow.test.tsx': ['positions'],
};

export default tseslint.config(
  { ignores: ['dist'] },
  { files: ['**/*.{ts,tsx,js,jsx,mjs,cjs}'], plugins: { local }, rules: { 'local/no-comments': 'error' } },
  {
    extends: [js.configs.recommended, ...tseslint.configs.strictTypeChecked],
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      'react-hooks': reactHooks,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      '@typescript-eslint/no-confusing-void-expression': ['error', { ignoreArrowShorthand: true }],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [noParentImports] }],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { sonarjs },
    rules: {
      'no-restricted-properties': ['error', newId],
      'sonarjs/cognitive-complexity': ['error', 15],
      complexity: ['error', 10],
      'max-depth': ['error', 4],
      'max-params': ['error', 4],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['**/*.test.*', 'src/test/**', ...FOLLOWS_SCREEN_SIZE],
    rules: {
      'no-restricted-globals': ['error', ...SCREEN_SIZE.map((name) => ({ name, message: screenSizeMessage }))],
      'no-restricted-properties': [
        'error',
        newId,
        ...['window', 'globalThis'].flatMap((object) => SCREEN_SIZE.map((property) => ({ object, property, message: screenSizeMessage }))),
      ],
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [security.configs.recommended],
    plugins: { sonarjs, sql },
    rules: {
      'sql/no-unsafe-query': ['error', { allowLiteral: true }],
      'sonarjs/sql-queries': 'error',
      'sonarjs/os-command': 'error',
      'sonarjs/no-os-command-from-path': 'error',
      'sonarjs/code-eval': 'error',
      'security/detect-object-injection': 'off',
      'security/detect-unsafe-regex': 'off',
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['**/*.test.*'],
    rules: {
      'max-lines-per-function': ['error', { max: 100, skipBlankLines: true, skipComments: true }],
    },
  },
  {
    files: ['src/**/*.tsx'],
    ignores: ['**/*.test.*'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "JSXOpeningElement[name.name='select']",
          message: 'Use Select from @/ui: a native select shows the system menu.',
        },
        {
          selector: "JSXAttribute[name.name='type'][value.value=/^(date|datetime-local|time|month|week|color)$/]",
          message: 'A native date or color control shows system chrome. Use a text field or a component from @/ui.',
        },
      ],
    },
  },
  { files: ['src/**/*.test.{ts,tsx}'], rules: { 'no-restricted-syntax': ['error', ...Object.values(testRules)] } },
  ...Object.entries({ ...MAY_MOCK_MODULES, ...TESTS_TO_FIX }).map(([file, exempt]) => ({
    files: [file],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...Object.entries(testRules)
          .filter(([name]) => !exempt.includes(name))
          .map(([, rule]) => rule),
      ],
    },
  })),
  prettier,
);
