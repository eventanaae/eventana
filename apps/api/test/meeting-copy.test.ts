import { describe, it, expect } from 'vitest';
import { meetingCopyText } from '../src/domain/meeting.js';

describe('meeting copy to the owner (8 Dec)', () => {
  it('lists done, in progress, questions and report links', () => {
    const t = meetingCopyText({ done: ['الإعلانات رجعت'], doing: [], ask: ['نزيد الميزانية؟'] }, [{ title: 'مراجعة الإعلانات', url: 'https://claude.ai/code/artifact/x' }]);
    expect(t).toContain('✅ خلص:');
    expect(t).not.toContain('🔄');
    expect(t).toContain('👈 نزيد الميزانية؟');
    expect(t).toContain('🔗 مراجعة الإعلانات: https://claude.ai/code/artifact/x');
  });
});

import { dailyReportMessage } from '../src/domain/meeting.js';
describe('short daily report message', () => {
  it('is three short lines with the link', () => {
    const t = dailyReportMessage('https://claude.ai/code/artifact/r', 2);
    expect(t.split('\n')).toHaveLength(3);
    expect(t).toContain('https://claude.ai/code/artifact/r');
    expect(t).toContain('2 أسئلة');
  });
});
