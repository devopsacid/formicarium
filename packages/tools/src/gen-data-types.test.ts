import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { SchemaDoc } from '@formicarium/data';
import {
  parseBibliographyMd,
  renderBibliography,
  renderTypes,
  readSchemas,
} from './gen-data-types.ts';

const dataDir = new URL('../../data/', import.meta.url);

describe('renderTypes', () => {
  const doc: SchemaDoc = {
    type: 'object',
    title: 'Thing',
    description: 'A thing.',
    additionalProperties: false,
    'x-optional': ['extra'],
    properties: {
      speedCmS: {
        type: 'number',
        minimum: 0,
        maximum: 1,
        description: 'Speed.',
        'x-unit': 'CmS',
        'x-class': 'speed',
      },
      kind: { type: 'string', enum: ['a', 'b'], description: 'Kind.' },
      rows: { type: 'array', items: { $ref: '#/$defs/Row' } },
      inner: {
        type: 'object',
        additionalProperties: false,
        properties: { flag: { type: 'boolean' } },
      },
      named: {
        type: 'object',
        additionalProperties: false,
        title: 'Named',
        properties: { n: { type: 'integer', minimum: 0, maximum: 1, 'x-unit': 'Count' } },
      },
      map: { type: 'object', 'x-values': { type: 'integer', minimum: 0, maximum: 9 } },
      extra: { type: 'string' },
    },
    $defs: {
      Row: {
        type: 'object',
        additionalProperties: false,
        title: 'Row',
        properties: { xCm: { type: 'number', minimum: 0, maximum: 1, 'x-unit': 'Cm' } },
      },
    },
  };

  it('writes interfaces, unions, optional keys and doc comments', () => {
    const out = renderTypes([['thing', doc]]);
    expect(out).toContain('export interface Thing {');
    expect(out).toContain('/** Speed. Unit CmS, class speed. */');
    expect(out).toContain('speedCmS: number;');
    expect(out).toContain("kind: 'a' | 'b';");
    expect(out).toContain('rows: Row[];');
    expect(out).toContain('inner: { flag: boolean };');
    expect(out).toContain('named: Named;');
    expect(out).toContain('map: Record<string, number>;');
    expect(out).toContain('extra?: string;');
    expect(out).toContain('export interface Row {');
    expect(out).toContain('export interface Named {');
  });

  it('is deterministic', () => {
    expect(renderTypes([['thing', doc]])).toBe(renderTypes([['thing', doc]]));
  });
});

describe('committed generated files', () => {
  it('types.ts is up to date with the schemas (regenerate with pnpm gen:data)', () => {
    const committed = readFileSync(new URL('src/generated/types.ts', dataDir), 'utf8');
    expect(committed).toBe(renderTypes(readSchemas()));
  });

  it('bibliography.json is the transcription of docs/design/bibliography.md', () => {
    const md = readFileSync(
      new URL('../../../docs/design/bibliography.md', import.meta.url),
      'utf8',
    );
    const committed = readFileSync(new URL('src/bibliography.json', dataDir), 'utf8');
    expect(committed).toBe(renderBibliography(parseBibliographyMd(md)));
  });
});

describe('parseBibliographyMd', () => {
  it('reads key, reference, status and use from the table rows', () => {
    const md = [
      '| key | reference | status | used for |',
      '| --- | --- | --- | --- |',
      '| `a1` | Author (2000). *Title*. Press. | verified | Things. |',
      '| `b2` | Other (2001). Paper. *J* 1, 2-3. | to verify | Stuff. |',
    ].join('\n');
    const e = parseBibliographyMd(md);
    expect(e.map((x) => x.key)).toEqual(['a1', 'b2']);
    expect(e[0]).toMatchObject({
      status: 'verified',
      reference: 'Author (2000). *Title*. Press.',
      usedFor: 'Things.',
    });
    expect(e[1]?.status).toBe('to-verify');
  });
});
