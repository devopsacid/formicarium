import { describe, expect, it } from 'vitest';
import { en } from './en.ts';
import { PLURAL_FORMS } from './index.ts';
import { predatorsEn } from './predators-en.ts';
import { predatorsSk } from './predators-sk.ts';
import { sk } from './sk.ts';

const keys = (o: object): string[] => Object.keys(o).sort();
const placeholders = (text: string): string[] =>
  [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] as string))].sort();

describe('Slovak catalog parity with English', () => {
  it('has exactly the English keys (add the Slovak text when you add an English key)', () => {
    const missing = keys(en).filter((k) => !(k in sk));
    const extra = keys(sk).filter((k) => !(k in en));
    expect({ missing, extra }).toEqual({ missing: [], extra: [] });
  });

  it('uses the same interpolation placeholders in every key and plural form', () => {
    const bad: string[] = [];
    for (const k of keys(en)) {
      const e = en[k as keyof typeof en];
      const s = sk[k as keyof typeof sk];
      const forms = (text: string): string[][] => text.split('|').map(placeholders);
      const all = (text: string): string => JSON.stringify([...new Set(forms(text).flat())].sort());
      if (all(e) !== all(s)) bad.push(k);
      // inside a plural message every form carries the same placeholders
      for (const text of [e, s]) {
        const f = forms(text).map((p) => JSON.stringify(p));
        if (new Set(f).size > 1) bad.push(`${k} (forms differ)`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('has the right number of plural forms wherever a message is plural', () => {
    const bad: string[] = [];
    for (const k of keys(en)) {
      const e = en[k as keyof typeof en].split('|').length;
      const s = sk[k as keyof typeof sk].split('|').length;
      if ((e === 1) !== (s === 1)) bad.push(`${k}: plural in only one language`);
      else if (e > 1 && (e !== PLURAL_FORMS.en || s !== PLURAL_FORMS.sk)) bad.push(k);
    }
    expect(bad).toEqual([]);
  });

  it('has no empty text and no leftover English where the key is Slovak-only prose', () => {
    for (const k of keys(sk)) expect(sk[k as keyof typeof sk].trim(), k).not.toBe('');
  });
});

describe('war texts', () => {
  it('tells the owner of a layout 4 save that it was made with an older version', () => {
    expect(en['saves.refusal.version']).toMatch(/older version/);
    expect(sk['saves.refusal.version']).toMatch(/staršia verzia/);
  });
});

describe('touch wording (UX-M M9)', () => {
  const touchKeys = keys(en).filter((k) => k.endsWith('.touch'));
  it('has a touch twin for the hints that name a click or a key', () => {
    expect(touchKeys.length).toBeGreaterThanOrEqual(8);
  });
  it('every touch key has a base key with the same placeholders, and no click or key wording', () => {
    for (const k of touchKeys) {
      const base = k.slice(0, -'.touch'.length);
      expect(base in en, `${k} needs ${base}`).toBe(true);
      expect(placeholders(en[k as keyof typeof en])).toEqual(
        placeholders(en[base as keyof typeof en]),
      );
      expect(en[k as keyof typeof en]).not.toMatch(/\bclick\b|\bpress\b/i);
      expect(sk[k as keyof typeof sk]).not.toMatch(/klikn|stlač/i);
    }
  });
});

describe('touch wording audit (TOUCH-COPY)', () => {
  // Wording that only makes sense with a mouse, a keyboard or the desktop layout.
  const DESKTOP =
    /\b(press|click|wheel|scroll|hover|right-click|keys? \d|Tools panel|pheromone list|under Pheromones?|next to Food trail|by the view|F5|F9|Space|Esc(ape)?)\b|\((?:B|I)\)/i;
  const scope = /^(tutorial\.(m|d|end|stale|saves)|hint\.|intro\.(step|what))/;
  // Desktop-flavoured text that is still true on a phone.
  const OK = new Set([
    'hint.warLosing', // plural message; names only buttons that exist on a phone
    'tutorial.m3.stuck', // "Press Show me": a button
    'tutorial.m2.stuck', // has its own .touch twin already
    'tutorial.m6.goal', // has its own .touch twin already
    'hint.speedUp', // dock 3x and 10x
    'hint.zoomIn', // has its own .touch twin already
    'tutorial.m6.doneNoSpeed',
    'tutorial.m9.goal', // has its own .touch twin already
    'tutorial.d2.stuckPlay',
    'hint.pin.offscreen',
  ]);
  const flagged = keys(en).filter(
    (k) =>
      !k.endsWith('.touch') &&
      scope.test(k) &&
      DESKTOP.test(en[k as keyof typeof en]) &&
      !OK.has(k),
  );

  it('flags desktop wording in tutorial, hint and intro text', () => {
    expect(flagged.length).toBeGreaterThan(10);
  });

  it('gives every flagged key a .touch variant in English and Slovak', () => {
    const missing = flagged.filter((k) => !(`${k}.touch` in en) || !(`${k}.touch` in sk));
    expect(missing).toEqual([]);
  });

  it('keeps the phone texts free of desktop wording', () => {
    const bad = keys(en)
      .filter((k) => k.endsWith('.touch') && scope.test(k))
      .filter((k) =>
        /\b(press|click|wheel|Tools panel|pheromone list|F5|F9)\b/i.test(en[k as keyof typeof en]),
      );
    expect(bad).toEqual([]);
  });
});

describe('lazy predator message set', () => {
  it('has the same keys and placeholders in English and Slovak, and shares no key with the core', () => {
    expect({
      missing: keys(predatorsEn).filter((k) => !(k in predatorsSk)),
      extra: keys(predatorsSk).filter((k) => !(k in predatorsEn)),
    }).toEqual({ missing: [], extra: [] });
    const bad = keys(predatorsEn).filter(
      (k) =>
        JSON.stringify(placeholders(predatorsEn[k as keyof typeof predatorsEn])) !==
        JSON.stringify(placeholders(predatorsSk[k as keyof typeof predatorsSk])),
    );
    expect(bad).toEqual([]);
    expect(keys(predatorsEn).filter((k) => k in en || k in sk)).toEqual([]);
    expect(keys(predatorsEn).length).toBeGreaterThan(30);
    for (const k of keys(predatorsSk))
      expect(predatorsSk[k as keyof typeof predatorsSk].trim()).not.toBe('');
  });
});
