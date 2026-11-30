import { config } from '../config.js';
import { pool } from '../db/pool.js';

/**
 * Owner, 1 Dec 2026: the office TV shows the estimated drive time from Eventana's base to each party.
 * Origin: EVENTANA_BASE_LOCATION, else the base saved with POST /api/team/board-base (app_kv).
 * Destination: the party's map pin, else its typed address + emirate. Google Distance Matrix, driving,
 * with live traffic for today/tomorrow. Cached 30 min per destination so the TV's minute refresh costs nothing.
 * The TV only gets minutes + km, never the customer's address.
 */
const cache = new Map<string, { at: number; v: { min: number; km: number } | null }>();
const TTL = 30 * 60_000;

export async function boardBase(): Promise<string | null> {
  if (config.eventanaBase) return config.eventanaBase;
  const r = await pool.query<{ k: string }>(`SELECT k FROM app_kv WHERE k LIKE 'eventana_base:%' LIMIT 1`).catch(() => ({ rows: [] as Array<{ k: string }> }));
  return r.rows[0] ? r.rows[0].k.slice('eventana_base:'.length) : null;
}

export async function setBoardBase(location: string): Promise<void> {
  await pool.query(`DELETE FROM app_kv WHERE k LIKE 'eventana_base:%'`);
  await pool.query(`INSERT INTO app_kv (k) VALUES ($1)`, [`eventana_base:${location.trim().slice(0, 300)}`]);
  cache.clear();
}

/** events.address is jsonb {area, villa, street, details}; location_note is free text. */
function addressText(a: unknown): string {
  if (!a) return '';
  if (typeof a === 'string') return a.trim();
  if (typeof a !== 'object') return '';
  const o = a as Record<string, unknown>;
  const details = String(o.details ?? '').trim();
  if (/united arab emirates|dubai|sharjah|abu dhabi|ajman|al ain|ras al|fujairah|umm al/i.test(details) && details.length > 12) return details;
  return [o.villa ? `Villa ${o.villa}` : '', o.street, o.area, details].map((x) => String(x ?? '').trim()).filter(Boolean).join(', ');
}

export function destinationOf(e: { map_lat?: number | null; map_lng?: number | null; location_note?: string | null; address?: unknown; emirate?: string | null }): string | null {
  const lat = Number(e.map_lat), lng = Number(e.map_lng);
  if (lat && lng && Math.abs(lat) > 1 && Math.abs(lng) > 1) return `${lat},${lng}`;
  const txt = [addressText(e.address), String(e.location_note ?? '').trim()].find((x) => x.length >= 6);
  if (!txt) return null;
  return /uae|united arab emirates/i.test(txt) ? txt : `${txt}, ${e.emirate ?? ''}, UAE`;
}

export async function driveEta(dest: string | null, live: boolean): Promise<{ min: number; km: number } | null> {
  if (!dest || !config.googleMapsApiKey) return null;
  const origin = await boardBase();
  if (!origin) return null;
  const key = `${origin}|${dest}|${live ? 1 : 0}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.v;
  let v: { min: number; km: number } | null = null;
  try {
    const u = new URL('https://maps.googleapis.com/maps/api/distancematrix/json');
    u.searchParams.set('origins', origin);
    u.searchParams.set('destinations', dest);
    u.searchParams.set('mode', 'driving');
    u.searchParams.set('region', 'ae');
    if (live) u.searchParams.set('departure_time', 'now');
    u.searchParams.set('key', config.googleMapsApiKey);
    const r = await fetch(u, { signal: AbortSignal.timeout(8000) });
    const j: any = await r.json();
    const el = j?.rows?.[0]?.elements?.[0];
    if (el?.status === 'OK') {
      const sec = Number(el.duration_in_traffic?.value ?? el.duration?.value);
      v = { min: Math.max(1, Math.round(sec / 60)), km: Math.round(Number(el.distance?.value) / 100) / 10 };
    }
  } catch (e) {
    console.error('[board-eta]', (e as Error).message);
  }
  cache.set(key, { at: Date.now(), v });
  return v;
}
