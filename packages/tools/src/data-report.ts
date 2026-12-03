/**
 * `fm data-report`: the myrmecologist review list (N12.2, ADR-005 section 4), generated from the
 * `sources` maps of the species, foods and materials files, the `x-verify` rows of the tuning schema and the
 * bibliography status. M5.14 requires every `verify` row to be reviewed and every `to-verify`
 * key to be checked; until then they are legal but visible.
 */
import {
  BIBLIOGRAPHY,
  DATA_FILES,
  FOODS_SCHEMA,
  MATERIALS_SCHEMA,
  SPECIES_SCHEMA,
  TUNING_SCHEMA,
  resolvePointer,
  type BibliographyDef,
  type DataFiles,
  type JsonSchema,
  type SchemaDoc,
  type SourceRecord,
} from '@formicarium/data';

export type Conf = 'Ln' | 'rel' | 'gen' | 'des';

export interface ReviewRow {
  /** `species/<id>`, `foods` or `materials`. */
  file: string;
  pointer: string;
  value: unknown;
  unit: string;
  description: string;
  conf: Conf;
  keys: { key: string; status: string }[];
}

export interface TuningRow {
  pointer: string;
  value: unknown;
  unit: string;
  description: string;
}

export interface DataReport {
  counts: { total: number; verify: number; byConf: Record<Conf, number> };
  /** Sourced values with `verify: true`. */
  review: ReviewRow[];
  /** Tuning rows the numbers file marks for review. */
  tuningReview: TuningRow[];
  /** Bibliography keys with status `to-verify` that a value cites. */
  keysToVerify: { key: string; reference: string; usedBy: string[] }[];
}

function schemaAt(doc: SchemaDoc, pointer: string): JsonSchema | undefined {
  let cur: JsonSchema | undefined = doc;
  for (const part of pointer.slice(1).split('/')) {
    if (cur === undefined) return undefined;
    const s: JsonSchema =
      cur.$ref === undefined ? cur : (doc.$defs?.[cur.$ref.slice('#/$defs/'.length)] as JsonSchema);
    cur = s.properties?.[part];
  }
  return cur;
}

function verifyRows(doc: SchemaDoc, data: unknown, pointers: readonly string[]): TuningRow[] {
  return pointers.map((pointer) => {
    const s = schemaAt(doc, pointer);
    return {
      pointer,
      value: resolvePointer(data, pointer),
      unit: s?.['x-unit'] ?? '',
      description: s?.description ?? '',
    };
  });
}

function xVerifyPointers(doc: SchemaDoc): string[] {
  const out: string[] = [];
  const walk = (s: JsonSchema, ptr: string): void => {
    const r =
      s.$ref === undefined ? s : (doc.$defs?.[s.$ref.slice('#/$defs/'.length)] as JsonSchema);
    if (r['x-verify'] === true || s['x-verify'] === true) out.push(ptr);
    for (const k of Object.keys(r.properties ?? {}))
      walk((r.properties as Record<string, JsonSchema>)[k] as JsonSchema, `${ptr}/${k}`);
  };
  walk(doc, '');
  return out;
}

export function buildDataReport(
  files: DataFiles = DATA_FILES,
  bibliography: BibliographyDef = BIBLIOGRAPHY,
): DataReport {
  const byConf: Record<Conf, number> = { Ln: 0, rel: 0, gen: 0, des: 0 };
  let total = 0;
  const review: ReviewRow[] = [];
  const cited = new Map<string, string[]>();
  const add = (
    label: string,
    doc: SchemaDoc,
    data: { sources: Record<string, SourceRecord> },
  ): void => {
    for (const pointer of Object.keys(data.sources)) {
      const rec = data.sources[pointer] as SourceRecord;
      total++;
      byConf[rec.conf]++;
      for (const key of rec.keys) {
        const list = cited.get(key) ?? [];
        list.push(`${label}${pointer}`);
        cited.set(key, list);
      }
      if (!rec.verify) continue;
      const s = schemaAt(doc, pointer);
      review.push({
        file: label,
        pointer,
        value: resolvePointer(data, pointer),
        unit: s?.['x-unit'] ?? '',
        description: s?.description ?? '',
        conf: rec.conf,
        keys: rec.keys.map((key) => ({
          key,
          status: bibliography.entries[key]?.status ?? 'unknown',
        })),
      });
    }
  };
  for (const sp of files.species) add(`species/${sp.id}`, SPECIES_SCHEMA, sp);
  add('foods', FOODS_SCHEMA, files.foods);
  add('materials', MATERIALS_SCHEMA, files.materials);
  const keysToVerify = [...cited.keys()]
    .filter((k) => bibliography.entries[k]?.status === 'to-verify')
    .sort()
    .map((key) => ({
      key,
      reference: bibliography.entries[key]?.reference ?? '',
      usedBy: cited.get(key) as string[],
    }));
  return {
    counts: { total, verify: review.length, byConf },
    review,
    tuningReview: verifyRows(TUNING_SCHEMA, files.tuning, xVerifyPointers(TUNING_SCHEMA)),
    keysToVerify,
  };
}

export function formatDataReport(r: DataReport): string {
  const out: string[] = [];
  const c = r.counts;
  out.push('data report: review list for the myrmecologist (N12.2, M5.14)');
  out.push(
    `sourced values: ${c.total}; values by confidence: Ln ${c.byConf.Ln}, rel ${c.byConf.rel}, gen ${c.byConf.gen}, des ${c.byConf.des}`,
  );
  out.push(
    `to review: ${c.verify} values with verify, ${r.tuningReview.length} tuning rows, ${r.keysToVerify.length} bibliography keys to verify`,
  );
  out.push('');
  out.push(`values to review (${r.review.length}):`);
  for (const x of r.review) {
    const keys = x.keys
      .map((k) => `${k.key}${k.status === 'verified' ? '' : ' (to verify)'}`)
      .join(', ');
    out.push(`  ${x.file}${x.pointer} = ${JSON.stringify(x.value)} ${x.unit} [${x.conf}] ${keys}`);
    out.push(`      ${x.description}`);
  }
  out.push('');
  out.push(`tuning rows to review (${r.tuningReview.length}):`);
  for (const x of r.tuningReview)
    out.push(`  tuning${x.pointer} = ${JSON.stringify(x.value)} ${x.unit}: ${x.description}`);
  out.push('');
  out.push(`bibliography keys to verify (${r.keysToVerify.length}):`);
  for (const k of r.keysToVerify)
    out.push(`  ${k.key}: ${k.reference} [${k.usedBy.length} values]`);
  return out.join('\n');
}

/** `fm data-report`. Exit 0, or 2 for bad arguments. */
export function dataReportCommand(
  args: readonly string[],
  files: DataFiles = DATA_FILES,
): { code: number; lines: string[] } {
  if (args.length > 0) return { code: 2, lines: ['usage: fm data-report'] };
  return { code: 0, lines: [formatDataReport(buildDataReport(files))] };
}
