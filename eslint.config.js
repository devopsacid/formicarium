import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// ADR-002 section 2: the only Math members the sim may touch (exactly specified by ECMA-262).
const ALLOWED_MATH = [
  'abs',
  'sign',
  'min',
  'max',
  'floor',
  'ceil',
  'round',
  'trunc',
  'fround',
  'imul',
  'clz32',
  'sqrt',
];
const ALLOWED_MATH_RE = `^(${ALLOWED_MATH.join('|')})$`;

// Everything the browser or Node adds on top of the ECMAScript globals.
const ecmaGlobals = new Set(Object.keys(globals.es2021));
const hostGlobals = [
  ...new Set([...Object.keys(globals.browser), ...Object.keys(globals.node), 'performance']),
].filter((name) => !ecmaGlobals.has(name) && !['globalThis'].includes(name));

const hostGlobalEntries = hostGlobals.map((name) => ({
  name,
  message: 'The sim is headless and deterministic: no DOM, Node or host globals.',
}));
const commonGlobals = [
  ...hostGlobalEntries,
  { name: 'Date', message: 'Wall-clock time is not allowed in the sim; use the tick counter.' },
  { name: 'Intl', message: 'Locale formatting is engine-specific; not allowed in the sim.' },
  { name: 'eval', message: 'eval is not allowed in the sim.' },
  { name: 'Function', message: 'The Function constructor is not allowed in the sim.' },
  {
    name: 'WeakRef',
    message: 'WeakRef exposes garbage-collection timing; not allowed in the sim.',
  },
  {
    name: 'FinalizationRegistry',
    message: 'FinalizationRegistry exposes garbage-collection timing; not allowed in the sim.',
  },
];
// The sim is single-threaded (ADR-002). protocol only names SharedArrayBuffer in message types.
const simGlobals = [
  ...commonGlobals,
  { name: 'Atomics', message: 'Atomics and threads are not allowed in the sim.' },
  { name: 'SharedArrayBuffer', message: 'SharedArrayBuffer is not allowed in the sim.' },
];
const protocolGlobals = commonGlobals;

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
    selector: "MemberExpression[object.name='Math'][computed=true]",
    message: 'Computed Math access is not allowed; call allowed Math functions by name.',
  },
  {
    selector: `MemberExpression[object.name='Math'][computed=false]:not([property.name=/${ALLOWED_MATH_RE}/])`,
    message: `This member is not on the Math allow-list (${ALLOWED_MATH.join(', ')}); other Math members are not bit-identical across engines. Use fixed-point, tables or the seeded RNG.`,
  },
  {
    selector: ":not(MemberExpression) > Identifier[name='Math']",
    message: 'Do not alias, destructure or pass Math around; call allowed functions directly.',
  },
  {
    selector: "MemberExpression[object.name='globalThis']",
    message: 'No globalThis access in the sim.',
  },
  {
    selector: "Identifier[name='globalThis']",
    message: 'No globalThis access in the sim.',
  },
  {
    selector: 'ForInStatement',
    message: 'for...in order is not part of the state contract; iterate typed arrays by index.',
  },
  {
    selector: 'CallExpression[callee.property.name=/^(sort|toSorted)$/][arguments.length=0]',
    message: 'sort() without a comparator orders by string; pass a total-order comparator.',
  },
  {
    selector:
      'CallExpression[callee.property.name=/^(sort|toSorted)$/]:matches([arguments.0.type="Identifier"][arguments.0.name="undefined"], [arguments.0.type="SpreadElement"])',
    message:
      'sort(undefined) and sort(...args) hide a missing comparator; pass an explicit total-order comparator.',
  },
  {
    selector: 'MemberExpression[computed=true][property.value=/^(sort|toSorted)$/]',
    message:
      "Computed ['sort'] access evades the comparator check; call .sort(comparator) by name.",
  },
  {
    selector:
      "CallExpression[callee.property.name='toString'][arguments.length>0]:not([arguments.0.value=10]):not([callee.object.type='BinaryExpression'][callee.object.operator=/^(>>>|>>|<<|\\|)$/])",
    message:
      'toString(radix) of a non-integer differs between engines; use (x >>> 0).toString(radix) (or | 0) on integers.',
  },
  {
    selector:
      'MemberExpression[property.name=/^(toFixed|toPrecision|toExponential|toLocaleString)$/]',
    message:
      'No string formatting of numbers in the sim (toFixed and friends); format outside sim.',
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

const determinismProperties = [
  ...['now', 'UTC', 'parse'].map((property) => ({ object: 'Date', property })),
];

export function determinismRules(globalsList, imports) {
  return {
    'no-restricted-globals': ['error', ...globalsList],
    'no-restricted-properties': ['error', ...determinismProperties],
    'no-restricted-syntax': ['error', ...simSyntax],
    'no-restricted-imports': ['error', imports],
  };
}

export const simRules = determinismRules(simGlobals, simImports);

// Parts of protocol that the sim imports (ADR-002 consequence 1): same rules, but protocol may
// import only relative files and may name SharedArrayBuffer in message types.
export const protocolRules = determinismRules(protocolGlobals, {
  patterns: [
    {
      regex: '^(?!\\.{1,2}(/|$)).+',
      message: 'protocol may import relative files only.',
    },
  ],
});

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
    files: ['packages/{render,render3d,ui,app}/**/*.ts'],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    // Import boundary (ADR-004 section 1): the main thread never imports the engine. Only the
    // worker path (`app/src/worker.ts` and `app/src/worker/**`) may load `sim` and `data`.
    files: ['packages/{render,render3d,ui}/**/*.{ts,tsx}', 'packages/app/src/**/*.{ts,tsx}'],
    ignores: ['packages/app/src/worker.ts', 'packages/app/src/worker/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^@formicarium/(sim|data)(/|$)',
              message:
                'The main thread must not import the sim or its data; only the worker path (app/src/worker*) may.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['packages/sim/**/*.ts'],
    languageOptions: { globals: {} },
    rules: simRules,
  },
  {
    // Tests may import the test runner only.
    files: ['packages/protocol/**/*.ts'],
    ignores: ['packages/protocol/**/*.test.ts', 'packages/protocol/**/*-stress-*.ts'], // test support may use any Math or Node
    languageOptions: { globals: {} },
    rules: protocolRules,
  },
  {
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
