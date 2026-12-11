import { describe, it, expect } from 'vitest';
import { asksTotal, packagesRepeated, DIRECT_Q_RE, AWAY_SALES_RULES, CATALOG_TEXT } from '../src/domain/sheikhaCustomer.js';

// Review of Sheikha's 0777 chats, 11 Dec 2026 (…8967): a total she asks for gets the number, not «it depends».
describe('Sheikha gives the total when asked (…8967)', () => {
  it('a total question keeps her own answer', () => {
    for (const t of ['يعني بيكون توتل كم', 'هذا بعد الخصم كم بيكون', 'كم بيكون المجموع؟', 'What is the total?', 'كم بيصير']) expect(asksTotal(t), t).toBe(true);
    // Her real answer can name two package prices: before, that swapped it for «السعر يعتمد على الباقة».
    expect(packagesRepeated('الفضية 4,799 درهم 💕 وإذا تبين النطاطية العادية الذهبية 5,999')).toBe(true);
    expect(DIRECT_Q_RE.test('يعني بيكون توتل كم')).toBe(true);
  });

  it('a general «how much» still gets the short «depends on the package» line', () => {
    for (const t of ['كم الأسعار؟', 'How much are your packages?', 'شو الاسعار', 'كم سعر الباقات']) expect(asksTotal(t), t).toBe(false);
  });

  it('the prompt asks for the catalogue total in words, prices unchanged', () => {
    expect(AWAY_SALES_RULES).toContain('16d2. A TOTAL SHE ASKS FOR');
    expect(AWAY_SALES_RULES).toContain('this never stops a total she ASKED for');
    expect(CATALOG_TEXT).toContain('4,799');
  });
});
