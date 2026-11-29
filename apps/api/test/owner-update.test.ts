import { describe, it, expect } from 'vitest';
import { isUpdateAsk } from '../src/domain/ownerUpdate.js';

describe('isUpdateAsk', () => {
  it('update asks', () => {
    expect(isUpdateAsk('عطيني الابديت')).toBe(true);
    expect(isUpdateAsk('شو صار؟')).toBe(true);
  });
  it('normal messages', () => {
    expect(isUpdateAsk('قولي لشيخه تذكر مارشا باجر')).toBe(false);
    expect(isUpdateAsk('شو صار على الفويس؟')).toBe(false);
    expect(isUpdateAsk('ابديت عن حجز هند')).toBe(false);
  });
});
