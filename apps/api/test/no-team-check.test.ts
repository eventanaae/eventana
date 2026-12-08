import { describe, it, expect } from 'vitest';
import { noTeamCheck } from '../src/domain/sheikhaCustomer.js';

describe('«خليني أشوف», not «the team» (owner, 8 Dec)', () => {
  it('rewrites team-check phrases', () => {
    expect(noTeamCheck('تمام حبيبتي 💕 بشيك مع التيم على أفكار حلوة وبرد عليج')).toBe('تمام حبيبتي 💕 خليني أشوف على أفكار حلوة وبرد عليج');
    expect(noTeamCheck('قاعدة أشيك لج مع التيم وبرد عليج')).toBe('خليني أشوف وبرد عليج');
    expect(noTeamCheck("I'm checking with our team if the main stage fits")).toBe("I'm checking if the main stage fits");
    expect(noTeamCheck("I'll check this reel with our team and get back to you")).toBe("I'll check this reel and get back to you");
    expect(noTeamCheck('Our team arrives 2 hours before')).toBe('Our team arrives 2 hours before');
  });
});
