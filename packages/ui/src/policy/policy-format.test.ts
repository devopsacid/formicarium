import { PolicyKey } from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import {
  CASTE_SLIDER,
  RISK_SLIDER,
  TASK_SLIDERS,
  clampPolicy,
  effectiveSliderValue,
  signedValue,
} from './policy-format.ts';

describe('effectiveSliderValue', () => {
  it('inverts the ADR-008 g.1 mapping (target shift = -value * 40 / 100)', () => {
    expect(effectiveSliderValue(-40)).toBe(100);
    expect(effectiveSliderValue(40)).toBe(-100);
    expect(effectiveSliderValue(-10)).toBe(25);
    expect(effectiveSliderValue(-5)).toBe(13); // fixture: 12.5 rounds up
    expect(effectiveSliderValue(0)).toBe(0);
    expect(Object.is(effectiveSliderValue(0), -0)).toBe(false);
  });
});

describe('signedValue', () => {
  it('prints a plus, a real minus and plain zero', () => {
    expect(signedValue(25)).toBe('+25');
    expect(signedValue(-10)).toBe('−10');
    expect(signedValue(0)).toBe('0');
  });
});

describe('slider specs', () => {
  it('cover the four task biases with the protocol ranges', () => {
    expect(TASK_SLIDERS.map((s) => s.key)).toEqual([
      PolicyKey.FORAGE_BIAS,
      PolicyKey.NURSE_BIAS,
      PolicyKey.DIG_BIAS,
      PolicyKey.GUARD_BIAS,
    ]);
    for (const s of TASK_SLIDERS) expect([s.min, s.max, s.ramped]).toEqual([-100, 100, true]);
    expect([RISK_SLIDER.min, RISK_SLIDER.max, RISK_SLIDER.ramped]).toEqual([-100, 100, false]);
    expect([CASTE_SLIDER.min, CASTE_SLIDER.max]).toEqual([0, 100]);
  });
  it('use a step that lands on integers inside the range', () => {
    for (const s of [...TASK_SLIDERS, RISK_SLIDER, CASTE_SLIDER]) {
      expect(Number.isInteger(s.step)).toBe(true);
      expect((s.max - s.min) % s.step).toBe(0);
    }
  });
});

describe('clampPolicy', () => {
  it('rounds and clamps to the key range', () => {
    expect(clampPolicy(PolicyKey.FORAGE_BIAS, 140)).toBe(100);
    expect(clampPolicy(PolicyKey.FORAGE_BIAS, -3.4)).toBe(-3);
    expect(clampPolicy(PolicyKey.CASTE_MAJOR_PCT, -5)).toBe(0);
  });
});
