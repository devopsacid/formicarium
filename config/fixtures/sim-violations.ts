// Deliberately violates every packages/sim lint rule. Linted only by config/lint-sim.test.ts.
// Every line that must be reported ends with a marker comment (see the test).
// Any report on a line without a marker fails the test.
import fs from 'node:fs'; // expect: 'node:fs'
import { something } from 'some-package'; // expect: 'some-package'
import { ok } from '@formicarium/data';

export const r = Math.random(); // expect: Math allow-list
export const t = Date.now(); // expect: 'Date'
export const d = new Date(); // expect: 'Date'
export const p = performance.now(); // expect: 'performance'
export const w = window.innerWidth; // expect: 'window'
export const doc = document.title; // expect: 'document'
export const s = Math.sin(1); // expect: Math allow-list
export const c = Math.cos(1); // expect: Math allow-list
export const tn = Math.tan(1); // expect: Math allow-list
export const a = Math.atan(1); // expect: Math allow-list
export const a2 = Math.atan2(1, 2); // expect: Math allow-list
export const pw = Math.pow(2, 3); // expect: Math allow-list
export const ex = Math.exp(1); // expect: Math allow-list
export const lg = Math.log(1); // expect: Math allow-list
export const hy = Math.hypot(3, 4); // expect: Math allow-list
export const cb = Math['cbrt'](8); // expect: Computed Math access
export const cs = Math['sqrt'](4); // expect: Computed Math access
export const pi = Math.PI; // expect: Math allow-list
export const f16 = Math.f16round(1); // expect: Math allow-list
export const opt = Math?.sin(1); // expect: Math allow-list
export const pp = 2 ** 3; // expect: Exponentiation
export const { sin } = Math; // expect: Do not alias
export const alias = Math; // expect: Do not alias
export const arr = [Math]; // expect: Do not alias
export const dyn = import('node:path'); // expect: Dynamic import
export const gt = globalThis; // expect: globalThis access
export const gm = globalThis.Math; // expect: globalThis access
export const keep = [fs, something, ok];

// prettier-ignore
for (const key in { a: 1 }) keep.push(key); // expect: for...in
export const sorted = [3, 1, 2].sort(); // expect: without a comparator
export const sorted2 = [3, 1, 2].toSorted(); // expect: without a comparator
export const typed = new Int32Array(2).sort(); // expect: without a comparator
export const at = Atomics.load(new Int32Array(1), 0); // expect: 'Atomics'
export const sab = new SharedArrayBuffer(8); // expect: 'SharedArrayBuffer'
export const fixed = (1.5).toFixed(2); // expect: string formatting of numbers
export const loc = (1.5).toLocaleString(); // expect: string formatting of numbers
export const ev = eval('1'); // expect: 'eval'
export const fn = new Function('return 1'); // expect: 'Function'
export const intl = new Intl.NumberFormat(); // expect: 'Intl'
export const wr = new WeakRef({}); // expect: 'WeakRef'
export const sortedU = [3, 1, 2].sort(undefined); // expect: sort(undefined)
export const sortedS = [3, 1, 2]['sort'](); // expect: Computed ['sort']
export const sortedC = [3, 1, 2]['toSorted']((a, b) => a - b); // expect: Computed ['sort']
export const radix = (0.1).toString(2); // expect: toString(radix)
export const radix2 = keep.length.toString(16); // expect: toString(radix)
export const sortedA = [3, 1, 2].sort(...[]); // expect: sort(undefined)
