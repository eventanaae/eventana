/** Night review 9 Dec: Shamma looks up only what looks like a customer or booking reference. */
import { describe, expect, it } from 'vitest';
import { lookupTerms } from '../src/domain/owner.js';

describe('Shamma booking lookups', () => {
  it('skips everyday words (used to be one query per 3-letter word)', () => {
    const t = lookupTerms('ابا اعرف شو صار على الحجوزات الحين، خلاص ولا بعدنا ننتظر؟ وكم الدخل هالشهر؟');
    expect(t).toEqual({ ids: [], phones: [], names: [], themes: [] });
    expect(lookupTerms('Can you check the report for today please').names).toEqual([]);
  });

  it('keeps booking ids, phones, names after a cue word, capitalised names and themes', () => {
    const t = lookupTerms('شو صار على حفلة نوف؟ و EV-2026-0200 والرقم 050 111 2222، وزبونة الشامسي تبا فروزن. Also Salama asked');
    expect(t.ids).toEqual(['EV-2026-0200']);
    expect(t.phones).toEqual(['501112222']);
    expect(t.names).toEqual(expect.arrayContaining(['نوف', 'الشامسي', 'Salama']));
    expect(t.themes).toEqual(['frozen']);
  });

  it('never takes a day or a theme for a name, and caps the lookups', () => {
    expect(lookupTerms('حفلة باجر وحفلة الخميس').names).toEqual([]);
    expect(lookupTerms('party for Frozen').names).toEqual([]);
    const many = lookupTerms('Amna Fatima Hind Maryam Noura Sara Reem');
    expect(many.names.length).toBeLessThanOrEqual(4);
  });
});
