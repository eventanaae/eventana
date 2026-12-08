import { useEffect, useState } from 'react';
import { api } from '../api';
import { Badge, Button, C, money, Panel, Spinner } from '../ui';
import { toAsciiDigits } from '../locale';

/**
 * Every rule Eventana operates by, editable here. The customer app reads
 * these from the engine at request time, so a change takes effect on the
 * next checkout — no app release, and nothing is hard-coded in the client.
 */
const MONEY_RULES: Array<{ key: string; label: string; help: string }> = [
  { key: 'byoDiscountThresholdFils', label: 'Build Your Own minimum spend', help: 'Eligible services must reach this before the discount unlocks. Delivery and the custom theme fee never count toward it.' },
  { key: 'customThemeFeeFils', label: 'Custom theme fee', help: 'Never discounted, never counts toward the minimum.' },
  { key: 'additionalHourFils', label: 'Additional hour', help: 'Sold after booking. The event still cannot run past midnight.' },
  { key: 'socksPerPairFils', label: 'Kids socks (per pair)', help: 'Offered after booking when the event includes an inflatable.' },
];

const NUMBER_RULES: Array<{ key: string; label: string; help: string; suffix?: string }> = [
  { key: 'byoDiscountPercent', label: 'Build Your Own discount', help: 'Applied to eligible services only.', suffix: '%' },
  { key: 'inventoryHoldMinutes', label: 'Inventory hold', help: 'How long checkout holds an asset before releasing it.', suffix: ' min' },
  { key: 'standardEventHours', label: 'Standard event length', help: 'The fixed party duration.', suffix: ' hours' },
  { key: 'latestEndHour', label: 'Latest end hour', help: '24 = midnight. No Eventana event may run past this.', suffix: ':00' },
  { key: 'activityMinimumChildren', label: 'Activity session minimum', help: 'Minimum billable children on a per-child activity.', suffix: ' kids' },
  { key: 'customTshirtMinimum', label: 'Customized t-shirt minimum', help: 'Minimum order quantity.', suffix: ' pcs' },
];

export function Settings({ role }: { role?: string }) {
  const [data, setData] = useState<any>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  // Money rules are edited as free AED TEXT (like delivery zones), NOT round-
  // tripped through fils on every keystroke — that round-trip ate the decimal
  // point, making fractional prices (e.g. 12.50) impossible to type.
  const [moneyText, setMoneyText] = useState<Record<string, string>>({});
  const [zoneDraft, setZoneDraft] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<string | null>(null);
  const [zoneBusy, setZoneBusy] = useState<string | null>(null);

  const load = () =>
    api.settings().then((d) => {
      setData(d);
      setDraft(Object.fromEntries(Object.entries(d.rules ?? {}).map(([k, v]) => [k, String(v)])));
      setMoneyText(
        Object.fromEntries(
          MONEY_RULES.map(({ key }) => [key, d.rules?.[key] != null ? String(Number(d.rules[key]) / 100) : '']),
        ),
      );
      setZoneDraft(
        Object.fromEntries(
          (d.deliveryZones ?? []).map((z: any) => [z.emirate, z.feeFils === null ? '' : String(z.feeFils / 100)]),
        ),
      );
    });

  useEffect(() => { load(); }, []);

  if (!data) return <Spinner />;

  const saveRules = async () => {
    const patch: Record<string, number | boolean> = {};
    const blank = (v: unknown) => v === '' || v === null || v === undefined;
    for (const { key } of MONEY_RULES) {
      if (blank(moneyText[key])) continue; // a cleared field must not silently save as 0
      const value = Math.round(Number(moneyText[key]) * 100); // AED text → fils
      if (Number.isFinite(value)) patch[key] = value;
    }
    for (const { key } of NUMBER_RULES) {
      if (blank(draft[key])) continue;
      const value = Number(draft[key]);
      if (Number.isFinite(value)) patch[key] = value;
    }
    try {
      await api.saveRules(patch);
      setSaved('Pricing rules saved — the next checkout uses them.');
      load();
    } catch {
      setSaved('Could not save — please try again.');
    }
    setTimeout(() => setSaved(null), 4000);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {saved && (() => {
        const isErr = /could ?n['’]?t|could not|issue|fail|error|problem/i.test(saved);
        return (
          <div style={{ background: isErr ? C.redSoft : C.greenSoft, color: isErr ? C.red : C.green, padding: '11px 16px', borderRadius: 12, fontSize: 12.5, fontWeight: 700 }}>
            {isErr ? '⚠️ ' : ''}{saved}
          </div>
        );
      })()}

      <Panel
        title="Pricing rules"
        action={<Button onClick={saveRules}>Save rules</Button>}
      >
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
          {MONEY_RULES.map((r) => (
            <div key={r.key}>
              <label style={labelStyle}>{r.label} (AED)</label>
              <input
                inputMode="decimal"
                value={moneyText[r.key] ?? ''}
                onChange={(e) =>
                  setMoneyText({ ...moneyText, [r.key]: toAsciiDigits(e.target.value).replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1') })
                }
                style={inputStyle}
              />
              <div style={helpStyle}>{r.help}</div>
            </div>
          ))}
          {NUMBER_RULES.map((r) => (
            <div key={r.key}>
              <label style={labelStyle}>
                {r.label}
                {r.suffix ?? ''}
              </label>
              <input
                value={draft[r.key] ?? ''}
                onChange={(e) => setDraft({ ...draft, [r.key]: toAsciiDigits(e.target.value).replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1') })}
                style={inputStyle}
              />
              <div style={helpStyle}>{r.help}</div>
            </div>
          ))}
        </div>
      </Panel>

      <Panel title="Delivery zones">
        <div style={{ fontSize: 12, fontWeight: 600, color: C.muted, marginBottom: 14, lineHeight: 1.6 }}>
          The customer never chooses a delivery fee — the engine derives it from the event location.
          Delivery is never discounted and never counts toward the Build Your Own minimum. Marking a
          zone unavailable blocks checkout for it entirely.
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {(data.deliveryZones ?? []).map((z: any) => (
            <div key={z.emirate} style={{ border: `1px solid ${C.line}`, borderRadius: 14, padding: '12px 14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ flex: 1, minWidth: 0, fontWeight: 700, fontSize: 13, color: C.ink }}>{z.zoneName}</span>
                <Badge tone={z.available ? 'ok' : 'error'}>{z.available ? 'Delivering' : 'Not serviced'}</Badge>
              </div>
              {z.specialConditions && (
                <div style={{ fontSize: 11, fontWeight: 600, color: C.muted, marginTop: 4 }}>{z.specialConditions}</div>
              )}
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 10 }}>
                <input
                  value={zoneDraft[z.emirate] ?? ''}
                  placeholder="Fee (AED)"
                  onChange={(e) => setZoneDraft({ ...zoneDraft, [z.emirate]: toAsciiDigits(e.target.value).replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1') })}
                  style={{ ...inputStyle, flex: 1, minWidth: 0, marginTop: 0 }}
                />
                <Button
                  tone="ghost"
                  style={{ padding: '9px 14px', fontSize: 11.5 }}
                  onClick={async () => {
                    const raw = zoneDraft[z.emirate] ?? '';
                    // The API keeps the current fee when it gets null (COALESCE), so
                    // an empty box never cleared anything — it just said "updated".
                    if (raw === '') { setSaved('Type the new fee first — an empty box leaves the fee as it is.'); setTimeout(() => setSaved(null), 4000); return; }
                    // Any non-numeric value (e.g. a lone ".") must NOT be sent.
                    if (!Number.isFinite(Number(raw))) { setSaved('Enter a valid fee amount.'); return; }
                    try {
                      await api.saveZone(z.emirate, { feeFils: Math.round(Number(raw) * 100) });
                      setSaved(`${z.zoneName} delivery fee updated.`);
                      load();
                    } catch {
                      setSaved('Could not save the delivery fee — please try again.');
                    }
                    setTimeout(() => setSaved(null), 4000);
                  }}
                >
                  Save
                </Button>
                <Button
                  tone="ghost"
                  disabled={zoneBusy === z.emirate}
                  style={{ padding: '9px 14px', fontSize: 11.5 }}
                  onClick={async () => {
                    // Stopping a zone blocks ALL checkout for that emirate — confirm first
                    // so a stray tap can't quietly take an emirate offline.
                    if (z.available && !window.confirm(`Stop delivery to ${z.zoneName}? Customers in this emirate won't be able to check out until you Start it again.`)) return;
                    setZoneBusy(z.emirate);
                    try {
                      await api.saveZone(z.emirate, { available: !z.available });
                      setSaved(`${z.zoneName} is now ${z.available ? 'stopped (checkout closed)' : 'open for checkout'}.`);
                      load();
                      setTimeout(() => setSaved(null), 4000);
                    } catch {
                      setSaved(`Couldn't update ${z.zoneName} — please try again.`);
                    } finally { setZoneBusy(null); }
                  }}
                >
                  {zoneBusy === z.emirate ? '…' : z.available ? 'Stop' : 'Start'}
                </Button>
              </div>
            </div>
          ))}
        </div>
      </Panel>

      {role === 'owner' && <TabbyWebhookPanel />}

      <Panel title="Integrations">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {(data.integrations ?? []).map((i: any) => (
            <div key={i.name} style={{ border: `1px solid ${C.lineSoft}`, borderRadius: 12, padding: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                <span style={{ fontSize: 13.5, fontWeight: 700, textTransform: 'capitalize', flex: 1 }}>
                  {i.name}
                </span>
                <Badge tone={i.mode === 'live' ? 'ok' : i.mode === 'sandbox' ? 'warn' : 'neutral'}>
                  {i.mode}
                </Badge>
              </div>
              <div style={{ fontSize: 12, fontWeight: 600, color: C.muted2, lineHeight: 1.6 }}>{i.note}</div>
              <div style={{ fontSize: 11, fontWeight: 600, color: C.muted, marginTop: 6, fontFamily: 'ui-monospace, monospace' }}>
                Webhook: {i.webhookUrl}
              </div>
              {i.missing?.length > 0 && (
                <div style={{ fontSize: 11, fontWeight: 700, color: C.yellowInk, marginTop: 6 }}>
                  Missing: {i.missing.join(', ')}
                </div>
              )}
            </div>
          ))}

          <div style={{ border: `1px solid ${C.lineSoft}`, borderRadius: 12, padding: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
              <span style={{ fontSize: 13.5, fontWeight: 700, flex: 1 }}>Google Maps</span>
              <Badge tone={data.googleMaps?.configured ? 'ok' : 'neutral'}>
                {data.googleMaps?.configured ? 'configured' : 'not configured'}
              </Badge>
            </div>
            <div style={{ fontSize: 12, fontWeight: 600, color: C.muted2, lineHeight: 1.6 }}>
              {data.googleMaps?.note}
            </div>
          </div>
        </div>

        <div
          style={{
            background: C.yellowSoft, color: C.yellowInk, borderRadius: 12,
            padding: '12px 15px', fontSize: 11.5, fontWeight: 600, lineHeight: 1.6, marginTop: 14,
          }}
        >
          <b>Secrets never live here.</b> Provider keys are read from the server’s environment
          variables only — never from this screen, never from the database, never from the mobile
          app. Anything pasted into a chat or a document should be treated as compromised and
          rotated.
        </div>
      </Panel>
    </div>
  );
}

/**
 * Owner-only. Tabby confirms bookings via a webhook that echoes back the static
 * secret we registered. If that secret drifts from ours, every webhook is
 * rejected and orders confirm ~10 min late via polling. One click re-registers
 * the webhook with our current secret so live confirmations are instant again.
 */
function TabbyWebhookPanel() {
  const [st, setSt] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => { api.tabbyWebhookStatus().then(setSt).catch(() => setSt({ error: true })); }, []);
  if (!st || st.error) return null;
  const register = async () => {
    setBusy(true); setNote(null);
    try {
      const r = await api.tabbyRegisterWebhook();
      setNote(`✓ Webhook re-registered (${r.isTest ? 'sandbox' : 'live'}). Tabby will now confirm bookings instantly.`);
    } catch (e: any) {
      setNote(e?.message || 'Could not re-register the webhook.');
    } finally { setBusy(false); }
  };
  return (
    <Panel title="🟢 Tabby — instant confirmation">
      <div style={{ fontSize: 12.5, fontWeight: 600, color: C.muted2, lineHeight: 1.65, marginBottom: 12 }}>
        Tabby confirms a paid booking through a webhook. If Tabby rejects it, the booking still
        confirms — but ~10 minutes later, from a backup check. Re-registering the webhook with the
        current secret makes those confirmations <b>instant</b>. Safe to run anytime.
      </div>
      <div style={{ fontSize: 11.5, fontWeight: 600, color: C.muted, marginBottom: 10, fontFamily: 'ui-monospace, monospace' }}>
        Mode: {st.mode} · Secret set: {st.secretConfigured ? 'yes' : 'no'} · {st.webhookUrl}
      </div>
      <Button onClick={register} disabled={busy || !st.canRegister}>
        {busy ? 'Re-registering…' : 'Re-register Tabby webhook'}
      </Button>
      {note && <div style={{ fontSize: 12, fontWeight: 700, color: note.startsWith('✓') ? C.green : C.red, marginTop: 10 }}>{note}</div>}
    </Panel>
  );
}

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 11.5,
  fontWeight: 700,
  color: C.ink,
  marginBottom: 5,
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  border: `1px solid ${C.line}`,
  borderRadius: 10,
  padding: '9px 12px',
  fontSize: 12.5,
  fontWeight: 600,
  outline: 'none',
  background: '#fff',
  color: C.ink,
};

const helpStyle: React.CSSProperties = {
  fontSize: 10.5,
  fontWeight: 600,
  color: C.muted,
  marginTop: 5,
  lineHeight: 1.5,
};

void money;
