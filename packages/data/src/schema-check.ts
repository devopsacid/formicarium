/**
 * Dependency-free interpreter for the JSON Schema subset of ADR-005 §2, plus canonical JSON.
 * No `new Function`, no `eval` (the CSP forbids them); pure; runs in Node and in the worker.
 *
 * Subset: type (object, array, number, integer, string, boolean), properties (all required unless
 * listed in `x-optional`), additionalProperties false on every object, minimum, maximum, enum,
 * const, items, minItems, maxItems, $ref to `#/$defs/...`, description, title, pattern.
 * Custom keywords: x-unit (`-` marks a dimensionless index whose M0 name has no suffix), x-class,
 * x-sourced, x-nohash, x-min-ticks, x-verify (tuning row for the review list), x-values (an
 * object whose keys are free and whose values all match one schema; used for maps such as
 * `sources`).
 */
import { UNIT_SUFFIXES, hasUnitSuffix } from './units.ts';

export type SchemaType = 'object' | 'array' | 'number' | 'integer' | 'string' | 'boolean';

export interface JsonSchema {
  type?: SchemaType;
  title?: string;
  description?: string;
  properties?: Record<string, JsonSchema>;
  additionalProperties?: false;
  minimum?: number;
  maximum?: number;
  enum?: readonly (string | number | boolean)[];
  const?: string | number | boolean;
  items?: JsonSchema;
  minItems?: number;
  maxItems?: number;
  pattern?: string;
  $ref?: string;
  $defs?: Record<string, JsonSchema>;
  $schema?: string;
  'x-optional'?: readonly string[];
  'x-unit'?: string;
  'x-class'?: string;
  'x-sourced'?: boolean;
  'x-nohash'?: boolean;
  'x-min-ticks'?: number;
  'x-verify'?: boolean;
  'x-values'?: JsonSchema;
}

/** A schema file: the root schema (its `$defs` are the targets of `$ref`). */
export type SchemaDoc = JsonSchema;

export const SUBSET_KEYWORDS: ReadonlySet<string> = new Set([
  '$schema',
  '$defs',
  '$ref',
  'type',
  'title',
  'description',
  'properties',
  'additionalProperties',
  'minimum',
  'maximum',
  'enum',
  'const',
  'items',
  'minItems',
  'maxItems',
  'pattern',
  'x-optional',
  'x-unit',
  'x-class',
  'x-sourced',
  'x-nohash',
  'x-min-ticks',
  'x-verify',
  'x-values',
]);

type Obj = Record<string, unknown>;

/** Module-level switch for the duration of one `checkSchema` call (the checker is synchronous). */
let asciiOnly = true;

function fail(path: string, message: string): never {
  throw new Error(`${path}: ${message}`);
}

function resolve(root: SchemaDoc, s: JsonSchema, path: string): JsonSchema {
  if (s.$ref === undefined) return s;
  const prefix = '#/$defs/';
  if (!s.$ref.startsWith(prefix)) return fail(path, `unsupported $ref ${s.$ref}`);
  const target = root.$defs?.[s.$ref.slice(prefix.length)];
  if (target === undefined) return fail(path, `unresolved $ref ${s.$ref}`);
  return target;
}

function isPlainObject(v: unknown): v is Obj {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function checkAscii(path: string, s: string): void {
  if (!asciiOnly) return;
  for (let i = 0; i < s.length; i++)
    if (s.charCodeAt(i) > 127) fail(path, 'must be ASCII (the data bundle is hashed as ASCII)');
}

/** Numbers carry at most 15 significant digits (ADR-002 data loading rule). */
function checkNumber(path: string, v: unknown, s: JsonSchema): void {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(path, 'must be a finite number');
  if (s.type === 'integer' && !Number.isInteger(v)) fail(path, 'must be an integer');
  const min = s.minimum ?? -Infinity;
  const max = s.maximum ?? Infinity;
  if (v < min || v > max) fail(path, `must be in ${min}..${max}, got ${v}`);
  if (Number(v.toPrecision(15)) !== v) fail(path, 'has more than 15 significant digits');
}

function check(root: SchemaDoc, schema: JsonSchema, v: unknown, path: string): void {
  const s = resolve(root, schema, path);
  if (s.const !== undefined && v !== s.const) fail(path, `must be ${String(s.const)}`);
  if (s.enum !== undefined && !s.enum.includes(v as string | number | boolean))
    fail(path, `must be one of ${s.enum.join(', ')}`);
  switch (s.type) {
    case undefined:
      return;
    case 'number':
    case 'integer':
      return checkNumber(path, v, s);
    case 'string':
      if (typeof v !== 'string') return fail(path, 'must be a string');
      checkAscii(path, v);
      if (s.pattern !== undefined && !new RegExp(s.pattern).test(v))
        fail(path, `must match ${s.pattern}`);
      return;
    case 'boolean':
      if (typeof v !== 'boolean') fail(path, 'must be a boolean');
      return;
    case 'array': {
      if (!Array.isArray(v)) return fail(path, 'must be an array');
      const lo = s.minItems ?? 0;
      const hi = s.maxItems ?? Infinity;
      if (v.length < lo || v.length > hi)
        fail(path, `needs ${lo}..${hi === Infinity ? 'n' : hi} items, got ${v.length}`);
      if (s.items !== undefined)
        v.forEach((e, i) => check(root, s.items as JsonSchema, e, `${path}[${i}]`));
      return;
    }
    case 'object': {
      if (!isPlainObject(v)) return fail(path, 'must be an object');
      if (s['x-values'] !== undefined) {
        for (const k of Object.keys(v)) {
          checkAscii(`${path}.${k}`, k);
          check(root, s['x-values'], v[k], `${path}.${k}`);
        }
        return;
      }
      const props = s.properties ?? {};
      const optional = s['x-optional'] ?? [];
      for (const key of Object.keys(props)) {
        if (!(key in v)) {
          if (!optional.includes(key)) fail(`${path}.${key}`, 'is missing');
          continue;
        }
        check(root, props[key] as JsonSchema, v[key], `${path}.${key}`);
      }
      for (const key of Object.keys(v)) if (!(key in props)) fail(`${path}.${key}`, 'is unknown');
      return;
    }
  }
}

/** Throws `Error("<path>: <message>")` for the first violation of `schema` by `value`. */
export function checkSchema(
  schema: SchemaDoc,
  value: unknown,
  path: string,
  options: { ascii?: boolean } = {},
): void {
  asciiOnly = options.ascii ?? true;
  try {
    check(schema, schema, value, path);
  } finally {
    asciiOnly = true;
  }
}

/**
 * Static check of a schema file itself: only subset keywords, `additionalProperties: false` on
 * every object, `x-optional` names are properties, every numeric property has an `x-unit` that is
 * a known suffix and that its key ends with, every `$ref` resolves.
 */
export function lintSchema(doc: SchemaDoc): void {
  const walk = (s: JsonSchema, path: string, key: string | undefined): void => {
    for (const k of Object.keys(s))
      if (!SUBSET_KEYWORDS.has(k)) fail(path, `keyword ${k} is outside the schema subset`);
    if (s.$ref !== undefined) {
      resolve(doc, s, path);
      return;
    }
    if (key !== undefined && (s.type === 'number' || s.type === 'integer')) {
      const unit = s['x-unit'];
      if (unit === undefined) fail(path, `numeric property ${key} needs x-unit`);
      if (unit !== '-') {
        if (!(UNIT_SUFFIXES as readonly string[]).includes(unit))
          fail(path, `x-unit ${unit} is not a known suffix`);
        if (!hasUnitSuffix(key, unit)) fail(path, `key ${key} must end with its x-unit ${unit}`);
      }
    }
    if (s.type === 'object') {
      if (s['x-values'] !== undefined) {
        walk(s['x-values'], `${path}.*`, undefined);
        return;
      }
      if (s.additionalProperties !== false) fail(path, 'object needs additionalProperties: false');
      const props = s.properties ?? {};
      for (const name of s['x-optional'] ?? [])
        if (!(name in props)) fail(path, `x-optional names ${name}, which is not a property`);
      for (const k of Object.keys(props)) walk(props[k] as JsonSchema, `${path}.${k}`, k);
    }
    if (s.type === 'array' && s.items !== undefined) walk(s.items, `${path}[]`, undefined);
  };
  walk(doc, '$', undefined);
  for (const name of Object.keys(doc.$defs ?? {}))
    walk((doc.$defs as Record<string, JsonSchema>)[name] as JsonSchema, `$defs.${name}`, undefined);
}

/** A copy of `value` without the properties that the schema marks `x-nohash`. */
export function stripNoHash(doc: SchemaDoc, value: unknown): unknown {
  const strip = (schema: JsonSchema | undefined, v: unknown): unknown => {
    if (schema === undefined) return v;
    const s = schema.$ref === undefined ? schema : resolve(doc, schema, '$');
    if (Array.isArray(v)) return v.map((e) => strip(s.items, e));
    if (!isPlainObject(v)) return v;
    const out: Obj = {};
    for (const k of Object.keys(v)) {
      if (s['x-values'] !== undefined) {
        out[k] = strip(s['x-values'], v[k]);
        continue;
      }
      const p = s.properties?.[k];
      if (p !== undefined && resolve(doc, p, '$')['x-nohash'] === true) continue;
      if (p !== undefined && p['x-nohash'] === true) continue;
      out[k] = strip(p, v[k]);
    }
    return out;
  };
  return strip(doc, value);
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Canonical JSON (ADR-005 §8): object keys sorted by UTF-16 code unit at every level, no
 * whitespace, numbers as `JSON.stringify` prints them.
 */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (isPlainObject(v)) {
    const keys = Object.keys(v).sort(cmp);
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(',')}}`;
  }
  const s = JSON.stringify(v);
  return s === undefined ? 'null' : s;
}
