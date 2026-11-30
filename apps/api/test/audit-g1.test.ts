import { describe, it, expect } from 'vitest';
import { afterUntil, untilEndMs } from '../src/domain/aiRuns.js';
import { routeTask } from '../src/domain/ownerTasks.js';
import { noPaths } from '../src/domain/ownerUpdate.js';
import { sameReminder, reminderKey } from '../src/domain/sheikha.js';

// Audit 30 Nov (management + customer-facing group).
describe('job end date (until)', () => {
  it('reads the Date that pg returns for a DATE column', () => {
    expect(untilEndMs(new Date('2026-11-28T00:00:00.000Z'))).toBe(Date.parse('2026-11-28T23:59:59Z'));
    expect(untilEndMs('2026-12-03')).toBe(Date.parse('2026-12-03T23:59:59Z'));
    expect(untilEndMs(null)).toBe(Infinity);
  });
  it('a paused job expects no slot after its last day', () => {
    const until = new Date('2026-11-28T00:00:00.000Z');
    expect(afterUntil(new Date('2026-11-28T07:52:00Z'), until)).toBe(false); // 28 Nov 11:52 Dubai
    expect(afterUntil(new Date('2026-11-29T07:52:00Z'), until)).toBe(true);  // 29 Nov 11:52 Dubai
    expect(afterUntil(new Date('2026-11-29T07:52:00Z'), null)).toBe(false);
  });
});

describe('owner task routing', () => {
  it('customer work goes to Sheikha, not the paused Hessa', () => {
    expect(routeTask('تابعي الزباين اللي ما حجزوا').assignee).toBe('شيخة');
    expect(routeTask('ردي على كومنتات انستقرام').assignee).toBe('شيخة');
  });
});

describe('owner update has no file paths', () => {
  it('drops paths and file names', () => {
    expect(noPaths('نسخة أولى جاهزة: raw/office/khalifa/2026-11-29_x.md')).toBe('نسخة أولى جاهزة');
    expect(noPaths('الملف report.docx جاهز')).toBe('الملف جاهز');
    expect(noPaths('خلص التذكير')).toBe('خلص التذكير');
  });
});

describe('Marsha reminders are not doubled', () => {
  it('same reminder with an extra note is the same', () => {
    expect(reminderKey('Buy strawberries 🍓 (you asked to be reminded at 11)')).toBe('buystrawberries');
    expect(sameReminder('Buy strawberries 🍓', 'Buy strawberries 🍓 (you asked to be reminded at 11)')).toBe(true);
  });
  it('different reminders stay different', () => {
    expect(sameReminder('Follow up on the van repair 🚐', 'Follow up on the Dubai TV email today 📺')).toBe(false);
    expect(sameReminder('Order coffee for the ENBD event', 'Buy strawberries')).toBe(false);
  });
});
