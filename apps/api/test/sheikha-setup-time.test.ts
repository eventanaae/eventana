/** Owner, 7 Dec: the setup-time flow (my_booking, add_team_note, change_party_time, extra-hours link). */
import { afterAll, describe, expect, it } from 'vitest';
import { closePool, pool } from '../src/db/pool.js';
import { checkout, deliverWebhook, eventsForOrder, paymentIdOf, sim } from './helpers.js';
import { addTeamNote, changePartyTime, extraHoursLinkFor, myBooking } from '../src/domain/sheikhaCustomer.js';

afterAll(async () => { await closePool(); });

async function booked() {
  const result = await checkout({ packageId: 'golden', services: [], startTime: '18:00' });
  const paymentId = paymentIdOf(result);
  sim().advance(paymentId, 'success');
  await deliverWebhook('tabby', paymentId);
  const [event] = await eventsForOrder(result.orderId);
  const phone = `97150${Math.floor(1e6 + Math.random() * 8e6)}`;
  await pool.query(`UPDATE customers SET phone = $2 WHERE id = $1`, [event.customer_id, phone]);
  // Other bookings of the shared test customer must not be picked: keep only this one upcoming.
  await pool.query(`UPDATE events SET cancelled_at = now() WHERE customer_id = $1 AND id <> $2`, [event.customer_id, event.id]);
  return { eventId: event.id as string, phone };
}

describe('setup-time flow', () => {
  it('reads the booking, notes the team, moves the time and refuses past midnight', async () => {
    const { eventId, phone } = await booked();
    const b = await myBooking(phone);
    expect(b.eventId).toBe(eventId);
    expect(b.start).toBe('6:00 PM');
    expect(b.teamArrives).toBe('4:00 PM');
    expect(b.readyBy).toBe('5:30 PM');

    expect((await addTeamNote(phone, 'Photo shoot: ready by 5:30 PM')).ok).toBe(true);
    const n = await pool.query(`SELECT team_note FROM events WHERE id = $1`, [eventId]);
    expect(n.rows[0].team_note).toContain('ready by 5:30 PM');

    expect((await changePartyTime(phone, '21:00')).error).toMatch(/12:00 AM/);
    const moved = await changePartyTime(phone, '19:00');
    expect(moved.ok).toBe(true);
    expect(moved.end).toBe('11:00 PM');
    const e = await pool.query(`SELECT start_time, base_end_time FROM events WHERE id = $1`, [eventId]);
    expect(e.rows[0]).toMatchObject({ start_time: '19:00', base_end_time: '23:00' });

    expect((await extraHoursLinkFor(phone, 2)).error).toMatch(/12:00 AM/);
    const link = await extraHoursLinkFor(phone, 1);
    expect(link.link).toBeTruthy();
    expect(link.total).toContain('600');
    expect(link.newEnd).toBe('12:00 AM');
  });

  it('says so when the number has no booking', async () => {
    expect((await myBooking('971500000001')).error).toMatch(/no upcoming booking/);
  });
});
