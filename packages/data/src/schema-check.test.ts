import { describe, expect, it } from 'vitest';
import {
  canonicalJson,
  checkSchema,
  lintSchema,
  stripNoHash,
  type SchemaDoc,
} from './schema-check.ts';

const doc: SchemaDoc = {
  type: 'object',
  additionalProperties: false,
  'x-optional': ['noteText'],
  properties: {
    schemaVersion: { type: 'integer', minimum: 1, maximum: 1, 'x-unit': 'Version' },
    kind: { enum: ['a', 'b'] },
    speedCmS: { type: 'number', minimum: 0.1, maximum: 16, 'x-unit': 'CmS' },
    rows: {
      type: 'array',
      minItems: 1,
      maxItems: 2,
      items: { $ref: '#/$defs/Row' },
    },
    inner: {
      type: 'object',
      additionalProperties: false,
      properties: { flag: { type: 'boolean' } },
    },
    names: { type: 'object', 'x-values': { type: 'integer', minimum: 0, maximum: 9 } },
    noteText: { type: 'string', 'x-nohash': true },
    secret: { type: 'string', pattern: '^[a-z]+$', 'x-nohash': true },
  },
  $defs: {
    Row: {
      type: 'object',
      additionalProperties: false,
      properties: { xCm: { type: 'number', minimum: 0, maximum: 10, 'x-unit': 'Cm' } },
    },
  },
};

const good = () => ({
  schemaVersion: 1,
  kind: 'a',
  speedCmS: 3,
  rows: [{ xCm: 1 }],
  inner: { flag: true },
  names: { p: 1, q: 2 },
  secret: 'abc',
});

describe('checkSchema', () => {
  it('accepts a valid document, with or without the optional key', () => {
    expect(() => checkSchema(doc, good(), 'doc')).not.toThrow();
    expect(() => checkSchema(doc, { ...good(), noteText: 'hello' }, 'doc')).not.toThrow();
  });

  it.each([
    [
      'missing key',
      (v: Record<string, unknown>) => delete v['speedCmS'],
      /doc\.speedCmS: is missing/,
    ],
    ['unknown key', (v: Record<string, unknown>) => (v['extra'] = 1), /doc\.extra: is unknown/],
    [
      'range',
      (v: Record<string, unknown>) => (v['speedCmS'] = 17),
      /doc\.speedCmS: must be in 0\.1\.\.16/,
    ],
    ['not finite', (v: Record<string, unknown>) => (v['speedCmS'] = Infinity), /finite/],
    [
      'digits',
      (v: Record<string, unknown>) => (v['speedCmS'] = 0.1234567890123456),
      /15 significant digits/,
    ],
    ['integer', (v: Record<string, unknown>) => (v['schemaVersion'] = 1.5), /must be an integer/],
    ['enum', (v: Record<string, unknown>) => (v['kind'] = 'c'), /doc\.kind: must be one of a, b/],
    [
      'array too long',
      (v: Record<string, unknown>) => (v['rows'] = [{ xCm: 1 }, { xCm: 1 }, { xCm: 1 }]),
      /doc\.rows: needs 1\.\.2 items/,
    ],
    [
      'ref target',
      (v: Record<string, unknown>) => (v['rows'] = [{ xCm: 11 }]),
      /doc\.rows\[0\]\.xCm/,
    ],
    [
      'nested type',
      (v: Record<string, unknown>) => (v['inner'] = { flag: 1 }),
      /doc\.inner\.flag: must be a boolean/,
    ],
    ['x-values', (v: Record<string, unknown>) => (v['names'] = { p: 10 }), /doc\.names\.p/],
    ['pattern', (v: Record<string, unknown>) => (v['secret'] = 'A1'), /doc\.secret: must match/],
    ['non-ASCII string', (v: Record<string, unknown>) => (v['noteText'] = 'café'), /ASCII/],
    ['array for object', (v: Record<string, unknown>) => (v['inner'] = []), /must be an object/],
  ])('rejects %s with the path', (_name, mutate, re) => {
    const v = good() as Record<string, unknown>;
    mutate(v);
    expect(() => checkSchema(doc, v, 'doc')).toThrow(re);
  });

  it('checks the unit suffix from x-unit against the key', () => {
    const bad: SchemaDoc = {
      type: 'object',
      additionalProperties: false,
      properties: { speedMps: { type: 'number', minimum: 0, maximum: 1, 'x-unit': 'CmS' } },
    };
    expect(() => lintSchema(bad)).toThrow(/speedMps.*CmS/);
  });
});

describe('lintSchema', () => {
  it('accepts the sample, rejects objects without additionalProperties false', () => {
    expect(() => lintSchema(doc)).not.toThrow();
    expect(() => lintSchema({ type: 'object', properties: {} } as SchemaDoc)).toThrow(
      /additionalProperties/,
    );
  });
  it('rejects keywords outside the subset and numbers without a unit', () => {
    expect(() => lintSchema({ type: 'string', oneOf: [] } as unknown as SchemaDoc)).toThrow(
      /oneOf/,
    );
    expect(() =>
      lintSchema({
        type: 'object',
        additionalProperties: false,
        properties: { count: { type: 'number', minimum: 0, maximum: 1 } },
      }),
    ).toThrow(/count.*x-unit/);
  });
  it('lets a dimensionless index opt out of the suffix rule with x-unit -', () => {
    expect(() =>
      lintSchema({
        type: 'object',
        additionalProperties: false,
        properties: { colony: { type: 'integer', minimum: 0, maximum: 7, 'x-unit': '-' } },
      }),
    ).not.toThrow();
  });
  it('can skip the ASCII rule for prose files', () => {
    const d: SchemaDoc = { type: 'string' };
    expect(() => checkSchema(d, 'H\u00f6lldobler', 'x')).toThrow(/ASCII/);
    expect(() => checkSchema(d, 'H\u00f6lldobler', 'x', { ascii: false })).not.toThrow();
  });
  it('rejects x-optional names that are not properties', () => {
    expect(() =>
      lintSchema({
        type: 'object',
        additionalProperties: false,
        'x-optional': ['ghost'],
        properties: {},
      }),
    ).toThrow(/ghost/);
  });
});

describe('canonical JSON and nohash stripping', () => {
  it('sorts keys at every level, no whitespace, JSON number text', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: 0.5 } })).toBe(
      '{"a":{"c":0.5,"d":[3,{"y":2,"z":1}]},"b":1}',
    );
  });
  it('sorts by UTF-16 code unit, not by locale', () => {
    expect(canonicalJson({ b: 1, B: 2, a: 3, _: 4 })).toBe('{"B":2,"_":4,"a":3,"b":1}');
  });
  it('is independent of the key order in the input', () => {
    expect(canonicalJson({ x: 1, y: { p: 1, q: 2 } })).toBe(
      canonicalJson({ y: { q: 2, p: 1 }, x: 1 }),
    );
  });
  it('removes x-nohash keys at every level', () => {
    const v = { ...good(), noteText: 'x' };
    const stripped = stripNoHash(doc, v) as Record<string, unknown>;
    expect('noteText' in stripped).toBe(false);
    expect('secret' in stripped).toBe(false);
    expect(stripped['speedCmS']).toBe(3);
    expect(stripNoHash(doc, { ...v, noteText: 'other' })).toEqual(stripped);
    expect('noteText' in v).toBe(true); // input not mutated
  });
});
