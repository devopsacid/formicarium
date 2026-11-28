import { describe, expect, it } from 'vitest';
import { PACKAGE_NAME } from './index.ts';

describe('@formicarium/tools', () => {
  it('exports its package name', () => {
    expect(PACKAGE_NAME).toBe('@formicarium/tools');
  });
});
