import { describe, expect, it } from 'vitest';
import { customerFirstName } from '../src/util/customerName.js';

describe('a WhatsApp name is used only when it is a real name (owner, 9 Dec)', () => {
  it('drops prayers, phrases and titles', () => {
    for (const n of ['سبحان الله و بحمده', 'الحمدلله دائماً', 'استغفر الله', 'ام محمد', 'Mom of 3', '🌸', 'يارب', 'FRH', 'Mrs Brn']) expect(customerFirstName(n)).toBe('');
  });
  it('keeps real first names', () => {
    expect(customerFirstName('Heba Al Mashri')).toBe('Heba');
    expect(customerFirstName('مهرة')).toBe('مهرة');
    expect(customerFirstName('Afra')).toBe('Afra');
  });
});
