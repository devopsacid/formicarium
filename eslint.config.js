import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const FORBIDDEN_MATH = [
  'random',
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'atan2',
  'sinh',
  'cosh',
  'tanh',
  'asinh',
  'acosh',
  'atanh',
  'pow',
  'exp',
  'expm1',
  'log',
  'log1p',
  'log2',
  'log10',
  'hypot',
  'cbrt',
];

// Everything the browser or Node adds on top of the ECMAScript globals.
const ecmaGlobals = new Set(Object.keys(globals.es2021));
const hostGlobals = [
  ...new Set([...Object.keys(globals.browser), ...Object.keys(globals.node), 'performance']),
].filter((name) => !ecmaGlobals.has(name) && !['globalThis'].includes(name));

const simGlobals = [
  ...hostGlobals.map((name) => ({
    name,
    message: 'The sim is headless and deterministic: no DOM, Node or host globals.',
  })),
  { name: 'Date', message: 'Wall-clock time is not allowed in the sim; use the tick counter.' },
];

const simSyntax = [
  {
    selector: 'ImportExpression',
    message: 'Dynamic import is not allowed in the sim.',
  },
  {
    selector: "BinaryExpression[operator='**']",
    message: 'Exponentiation is not bit-identical across engines; use tables or multiplication.',
  },
  {
    selector: "AssignmentExpression[operator='**=']",
    message: 'Exponentiation is not bit-identical across engines; use tables or multiplication.',
  },
  {
    selector: "VariableDeclarator[init.name='Math'], AssignmentExpression[right.name='Math']",
    message: 'Do not alias or destructure Math; call allowed functions directly.',
  },
  {
    selector: "MemberExpression[object.name='globalThis']",
    message: 'No globalThis access in the sim.',
  },
];

const simImports = {
  patterns: [
    {
      regex: '^(?!@formicarium/(data|protocol)(/|$)|\\.{1,2}(/|$)).+',
      message: 'sim may only import @formicarium/data, @formicarium/protocol and relative files.',
    },
  ],
};

export const simRules = {
  'no-restricted-globals': ['error', ...simGlobals],
  'no-restricted-properties': [
    'error',
    ...FORBIDDEN_MATH.map((property) => ({
      object: 'Math',
      property,
      message: `Math.${property} is not deterministic across JS engines; use fixed-point, tables or the seeded RNG.`,
    })),
    ...['now', 'UTC', 'parse'].map((property) => ({ object: 'Date', property })),
  ],
  'no-restricted-syntax': ['error', ...simSyntax],
  'no-restricted-imports': ['error', simImports],
};

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      '**/test-results/**',
      '**/playwright-report/**',
      'config/fixtures/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ['packages/{render,ui,app}/**/*.ts'],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    files: ['packages/sim/**/*.ts'],
    languageOptions: { globals: {} },
    rules: simRules,
  },
  {
    // Tests may import the test runner only.
    files: ['packages/sim/**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(?!vitest$|@formicarium/(data|protocol)(/|$)|\\.{1,2}(/|$)).+',
              message: 'sim tests may import vitest, data, protocol and relative files only.',
            },
          ],
        },
      ],
    },
  },
);
