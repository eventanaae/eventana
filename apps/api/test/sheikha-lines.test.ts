import { describe, it, expect } from 'vitest';
import { toLines } from '../src/domain/sheikha.js';

describe('Sheikha to Marsha: lines, not a paragraph (owner, 8 Dec)', () => {
  it('splits a long block at sentence ends, keeps times', () => {
    const p = "You're right, sorry, I'd already answered her 🙏 Salama got my reply at 1:47 PM and has read it: party 6:00–10:00 PM, team arrives at 4:00 PM, setup done by 5:30 PM at the latest. I also told her I've let the team know she has a photographer. She replied \"inshallah\", so nothing's needed from you.";
    const out = toLines(p).split('\n');
    expect(out.length).toBe(3);
    expect(out[0]).toContain('6:00–10:00 PM');
    expect(toLines('Short one.')).toBe('Short one.');
    expect(toLines('a\nb')).toBe('a\nb');
  });
});
