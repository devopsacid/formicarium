import { describe, expect, it } from 'vitest';
import { FIX_ONE, fixDiv, fixExp, fixFromInt, fixMul, fixSqrt, fixToQ } from './bigfix.ts';

describe('BigInt fixed point (init-time curves)', () => {
  it('multiplies, divides and converts', () => {
    expect(fixMul(fixFromInt(3), fixFromInt(5))).toBe(fixFromInt(15));
    expect(fixDiv(fixFromInt(1), fixFromInt(4))).toBe(FIX_ONE / 4n);
    expect(fixToQ(fixFromInt(3), 8)).toBe(768);
  });
  it('rounds to nearest, half up, for negative values too', () => {
    expect(fixToQ(FIX_ONE / 2n, 0)).toBe(1);
    expect(fixToQ(-FIX_ONE / 2n, 0)).toBe(0);
    expect(fixToQ(-FIX_ONE / 2n - 1n, 0)).toBe(-1);
  });
  it('sqrt(2) in Q30', () => {
    expect(fixToQ(fixSqrt(fixFromInt(2)), 30)).toBe(1_518_500_250);
  });
  it('exp matches reference values in Q30 and Q20', () => {
    expect(fixToQ(fixExp(fixFromInt(1)), 30)).toBe(2_918_732_889);
    expect(fixToQ(fixExp(fixFromInt(-1)), 30)).toBe(395_007_542);
    expect(fixToQ(fixExp(FIX_ONE / 2n), 20)).toBe(1_728_810);
    expect(fixExp(0n)).toBe(FIX_ONE);
  });
});
