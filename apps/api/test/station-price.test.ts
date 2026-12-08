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

describe('kiosk upgrades at kids parties (owner, 8 Dec)', () => {
  it('+1,000 customised, +2,000 booth, per kiosk', async () => {
    const { kioskUpgradeItems } = await import('../src/domain/sheikhaCustomer.js');
    expect(kioskUpgradeItems({ customised: 2, booth: 1 })).toEqual([
      { name: 'Kiosk upgrade: customised on the party theme', priceFils: 100_000, qty: 2 },
      { name: 'Kiosk upgrade: Carnival Station', priceFils: 200_000, qty: 1 },
    ]);
    expect(kioskUpgradeItems(undefined)).toEqual([]);
  });
});
