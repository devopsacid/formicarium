// Deliberately violates every packages/sim lint rule. Linted only by config/lint-sim.test.ts.
import fs from 'node:fs';
import { something } from 'some-package';
import { ok } from '@formicarium/data';

export const r = Math.random();
export const t = Date.now();
export const d = new Date();
export const p = performance.now();
export const w = window.innerWidth;
export const doc = document.title;
export const s = Math.sin(1);
export const c = Math.cos(1);
export const tn = Math.tan(1);
export const a = Math.atan(1);
export const a2 = Math.atan2(1, 2);
export const pw = Math.pow(2, 3);
export const ex = Math.exp(1);
export const lg = Math.log(1);
export const hy = Math.hypot(3, 4);
export const cb = Math['cbrt'](8);
export const pp = 2 ** 3;
export const { sin } = Math;
export const dyn = import('node:path');
export const keep = [fs, something, ok];
