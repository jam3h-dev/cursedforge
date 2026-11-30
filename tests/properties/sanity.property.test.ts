/**
 * Sanity property test to verify fast-check integration
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';

describe('Property-Based Testing Sanity', () => {
  it('should verify array reverse is involutive', () => {
    fc.assert(
      fc.property(fc.array(fc.integer()), (arr) => {
        const reversed = [...arr].reverse();
        const doubleReversed = [...reversed].reverse();
        expect(doubleReversed).toEqual(arr);
      })
    );
  });
});
