import { test, expect } from 'vitest';
import { bodyFor, render, CUSTOMER_TEMPLATES } from '../src/integrations/customerNotify0777.js';

test('customer notifications for 0777 (owner, 8 Dec)', () => {
  expect(CUSTOMER_TEMPLATES).toContain('booking_confirmation');
  expect(CUSTOMER_TEMPLATES).not.toContain('driver_new_order' as never);
  for (const n of CUSTOMER_TEMPLATES) for (const l of ['ar', 'en'] as const) expect(bodyFor(n, l), `${n} ${l}`).not.toBeNull();
  const ar = render('booking_confirmation', 'ar', ['سارة', 'آدم', 'الجمعة 11 ديسمبر', '6:00 PM', 'دبي', 'EV-1', 'AED 4,000']);
  expect(ar).toContain('وكل تفاصيل الحجز مع الفاتورة وصلتكم بعد على الإيميل');
  expect(ar).toContain('هلا سارة');
  expect(render('booking_confirmation', 'en', ['Sara', 'Adam', 'Fri', '6 PM', 'Dubai', 'EV-1', 'AED 1'])).toContain('in your email too');
});
