import { describe, it, expect } from 'vitest';
import { questionText } from '../src/domain/sheemQuestions.js';

describe('questions to Sheem (owner, 8 Dec)', () => {
  it('short lines, never one paragraph', () => {
    const t = questionText(12, '+971 50 111 2222', 'Salama', 'تقدرون تسوون ستاند كاندي بار؟', 'price of a candy bar stand');
    const lines = t.split('\n');
    expect(lines[0]).toBe('❓ سؤال #12 من كستمر');
    expect(lines.length).toBe(5);
    expect(t).toContain('كتبت: «تقدرون تسوون ستاند كاندي بار؟»');
    expect(t).toContain('ردي على هالرسالة');
  });
});
