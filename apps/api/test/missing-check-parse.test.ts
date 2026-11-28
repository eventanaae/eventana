import { describe, it, expect } from 'vitest';
import { parseBought } from '../src/domain/missingCheck.js';

describe('parseBought', () => {
  it('numbers', () => { expect(parseBought('1, 3', 4)).toEqual([1, 3]); expect(parseBought('bought 2 and 2', 3)).toEqual([2]); });
  it('arabic digits', () => { expect(parseBought('١ و ٣', 3)).toEqual([1, 3]); });
  it('all / none', () => { expect(parseBought('All', 3)).toEqual([1, 2, 3]); expect(parseBought('none', 3)).toEqual([]); expect(parseBought('not yet', 2)).toEqual([]); });
  it('unclear', () => { expect(parseBought('all except 2', 3)).toBeNull(); expect(parseBought('9', 3)).toBeNull(); expect(parseBought('hello', 3)).toBeNull(); });
});
