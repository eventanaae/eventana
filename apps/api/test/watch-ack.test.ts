import { describe, expect, it } from 'vitest';
import { isAckOnly } from '../src/domain/sheikhaWatch.js';

describe('watched customer: an acknowledgement is not an answer (owner, 7 Dec)', () => {
  it('skips plain acknowledgements', () => {
    expect(isAckOnly('hello ok sure')).toBe(true);
    expect(isAckOnly('Hello / ok sure 👍')).toBe(true);
    expect(isAckOnly('تمام إن شاء الله')).toBe(true);
    expect(isAckOnly('هلا، اوكي')).toBe(true);
  });
  it('wakes Sheikha for a pin, a photo or real content', () => {
    expect(isAckOnly('📍 Location pin: https://maps.google.com/?q=25.1,55.2')).toBe(false);
    expect(isAckOnly('ok [photo]')).toBe(false);
    expect(isAckOnly('ok but can we move the party to 7pm?')).toBe(false);
    expect(isAckOnly('ابي اغير الثيم')).toBe(false);
  });
});
