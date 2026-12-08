import { describe, it, expect } from 'vitest';
import { stationPriceAed, boothStationPriceAed } from '../src/domain/sheikhaCustomer.js';

describe('food stations for events (owner, 8 Dec)', () => {
  it('kiosk ÷ 40 × guests, +1,000 customised, never below the kiosk', () => {
    expect(stationPriceAed(780, 100)).toBe(1950);
    expect(stationPriceAed(780, 100, true)).toBe(2950);
    expect(stationPriceAed(780, 20)).toBe(780);
    expect(boothStationPriceAed(780, 100)).toBe(3950);
  });
});
