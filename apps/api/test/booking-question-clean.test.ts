import { describe, expect, it } from 'vitest';
import { cleanBookingQuestion } from '../src/integrations/d360.js';

describe('booking question inside the template (owner, 7 Dec)', () => {
  it('drops the greeting, "this is Eventana", the party date and the thanks', () => {
    const r = cleanBookingQuestion("Hi Salama, this is Eventana 🌿 For your party on Sat 12 Dec, could you please share the map pin of the venue? You can send it from Google Maps (drop a pin and share the location). Thank you!");
    expect(r.name).toBe('Salama');
    expect(r.question).toBe('could you please share the map pin of the venue? You can send it from Google Maps (drop a pin and share the location)');
  });
  it('handles an emoji greeting without a name', () => {
    const r = cleanBookingQuestion('Hi 🎈 This is Eventana. For your party on Sat 12 Dec, could you please send us your exact location? Tap the attachment icon in WhatsApp, then Location, and send the pin. Thank you!');
    expect(r.name).toBe('');
    expect(r.question.startsWith('could you please send us your exact location')).toBe(true);
    expect(r.question.endsWith('send the pin')).toBe(true);
  });
  it('keeps a given name and a plain question as is', () => {
    expect(cleanBookingQuestion('what time should the setup start?', 'Moza')).toEqual({ name: 'Moza', question: 'what time should the setup start' });
  });
  it('cleans Arabic too', () => {
    const r = cleanBookingQuestion('هلا موزة، معاكم إيفنتانا. بخصوص حفلتكم يوم الجمعة، ممكن ترسلين لوكيشن البيت؟ شكراً');
    expect(r.name).toBe('موزة');
    expect(r.question).toBe('ممكن ترسلين لوكيشن البيت');
  });
});
