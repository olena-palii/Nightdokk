import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import security from 'eslint-plugin-security';
import sonarjs from 'eslint-plugin-sonarjs';
import sql from 'eslint-plugin-sql';
import tseslint from 'typescript-eslint';
import local from '../frontend/eslint-no-comments.js';

const withTypeScriptEnding = {
  regex: '^\\.{1,2}/.*(?<!\\.ts)$',
  message: 'Node runs the .ts files directly: write the whole name of the file, such as ./clock.ts.',
};

const nodeRules = [
  {
    selector: 'ImportExpression > Literal.source[value=/^[.]/]:not([value=/[.]ts$/])',
    message: withTypeScriptEnding.message,
  },
  {
    selector: 'ImportExpression[source.type!="Literal"]',
    message: 'Write the path of an import in plain quotes: the checks of imports and features read only those.',
  },
  { selector: 'Decorator', message: 'Node runs the .ts files directly and knows no decorators.' },
];

const productRules = [
  ...nodeRules,
  {
    selector: 'ImportExpression[source.value=/^(node:|fs|child_process)/]',
    message: 'Import a module of Node at the top of the file: the rules about the disk and processes see only that.',
  },
];

const testRules = [
  {
    selector: 'CallExpression[callee.property.name="toMatchSnapshot"]',
    message: 'Snapshots are banned; assert what the code must do instead.',
  },
];

const onlyThere = 'Only the files of the start, the stop and the cleanup change a container. Ask SessionStops or SessionLaunches.';
const stopAllRule = { selector: 'MemberExpression[property.name="stopAll"]', message: onlyThere };
const containerRules = [
  'MemberExpression[property.name=/^(discard|releaseNetwork|closeNetwork)$/]',
  'MemberExpression[object.name="containers"][property.name=/^(create|start|stop|stopUnneeded|remove)$/]',
  'MemberExpression[object.property.name="containers"][property.name=/^(create|start|stop|stopUnneeded|remove)$/]',
  'VariableDeclarator[id.type="Identifier"][id.name!="containers"][init.property.name="containers"]',
  'ObjectPattern > Property[key.name="containers"][value.name!="containers"]',
].map((selector) => ({ selector, message: `${onlyThere} Keep the name containers.` }));

const onTheDisk = {
  regex: '^(node:)?fs(/promises)?$',
  message: 'The disk belongs to the executor: ask a port in core/executor.ts.',
};
const aProcess = {
  regex: '^(node:)?child_process$',
  message: 'Only src/executor/ starts processes.',
};

export default tseslint.config(
  { files: ['**/*.{ts,js}'], plugins: { local }, rules: { 'local/no-comments': 'error' } },
  {
    files: ['**/*.ts'],
    extends: [js.configs.recommended, ...tseslint.configs.strictTypeChecked, security.configs.recommended],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    plugins: { sonarjs, sql },
    rules: {
      '@typescript-eslint/no-confusing-void-expression': ['error', { ignoreArrowShorthand: true }],
      'no-restricted-imports': ['error', { patterns: [withTypeScriptEnding] }],
      'no-restricted-syntax': ['error', ...productRules],
      'sonarjs/cognitive-complexity': ['error', 15],
      complexity: ['error', 10],
      'max-depth': ['error', 4],
      'max-params': ['error', 4],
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
    files: ['src/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: { 'max-lines-per-function': ['error', { max: 100, skipBlankLines: true, skipComments: true }] },
  },
  {
    files: ['src/{app,features}/**/*.ts'],
    rules: { 'no-restricted-syntax': ['error', ...productRules, stopAllRule, ...containerRules] },
  },
  {
    files: ['src/app/{agentStarts,containerCleanup,containers}.ts', 'src/features/local-checks/localChecks.ts'],
    rules: { 'no-restricted-syntax': ['error', ...productRules, stopAllRule] },
  },
  {
    files: ['src/app/{sessionLaunches,sessionStops}.ts'],
    rules: { 'no-restricted-syntax': ['error', ...productRules] },
  },
  {
    files: ['src/**/*.ts'],
    ignores: ['**/*.test.ts', 'src/{executor,test}/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: [withTypeScriptEnding, aProcess] }] },
  },
  {
    files: ['src/{app,core}/**/*.ts', 'src/features/local-checks/**/*.ts'],
    ignores: ['**/*.test.ts', 'src/app/{checkLogs,forbiddenList,logArchive,logFiles,savedLog,serverDisk}.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: [withTypeScriptEnding, aProcess, onTheDisk] }] },
  },
  { files: ['**/*.test.ts'], rules: { 'no-restricted-syntax': ['error', ...nodeRules, ...testRules] } },
  {
    files: [
      'src/database/**/*.ts',
      'src/test/**/*.ts',
      'src/app/{forbiddenList,logFiles,savedLog,logArchive,checkLogs}{,.*}.ts',
      'src/executor/{keptExecutor,codeRepository,containers,gitHub,logLines,pageBuild,projectFolders,remoteGit,secretSearch,sessionFiles,startExecutor,updateCommand,workspaces}.test.ts',
      'src/start/*.test.ts',
      'src/features/{doctor,doctor-database}/*.test.ts',
    ],
    rules: { 'security/detect-non-literal-fs-filename': 'off' },
  },
  prettier,
);
