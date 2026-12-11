/**
 * Claude (Anthropic Messages API) — a thin adapter over the REST endpoint, no
 * SDK dependency (the build is `npm ci` with no new packages, exactly like the
 * email/whatsapp adapters). Used to write short, on-brand text — currently the
 * personalised Google-review replies. When ANTHROPIC_API_KEY is unset the whole
 * thing is a graceful no-op (returns null) so the caller falls back to templates.
 */
import { config } from '../config.js';

/**
 * Owner, 29 Nov (the credit ran out at 19:18 and everyone went silent): when the API says
 * the credit is used up, tell the team at once (Marsha on WhatsApp, no AI needed) and put it
 * in the owner's meeting digest. At most once every 6 hours.
 */
export async function noteApiFailure(status: number, body: string, opts: { test?: boolean } = {}): Promise<string> {
  if (!opts.test && !/credit balance|billing|insufficient|quota/i.test(body)) return 'not_credit';
  try {
    const { pool } = await import('../db/pool.js');
    if (!opts.test) {
      const once = await pool.query(`INSERT INTO app_kv (k) VALUES ($1) ON CONFLICT DO NOTHING RETURNING k`, [`ai_credit_out_${Math.floor(Date.now() / 21_600_000)}`]);
      if (!once.rowCount) return 'already_sent';
    }
    const { queueOwnerDigest } = await import('../domain/ownerTasks.js');
    await queueOwnerDigest('رصيد الذكاء الاصطناعي خلص', 'شمّا وشيخة ما يقدرون يردون لين ينشحن الرصيد من صفحة الفواتير في Anthropic (console.anthropic.com).').catch(() => {});
    // Owner, 29 Nov: «لازم يوصل لي انا» — straight to Sheem on WhatsApp (plain text, no AI needed),
    // with the top-up link; Marsha is told too so customers are handled meanwhile.
    const { OWNER_PHONE } = await import('../domain/owner.js');
    const { sendWhatsAppText, sendWhatsAppTemplate } = await import('./whatsapp.js');
    const ownerMsg = '⚠️ رصيد الذكاء الاصطناعي خلص\n\nشمّا وشيخة ما يقدرون يردون لين ينشحن.\n\n💳 اشحنيه من هني:\nhttps://console.anthropic.com/settings/billing';
    // Night sweep 8 Dec: outside the 4077 24-hour window Meta accepts the text and drops it (131047),
    // so the template was never tried. Go straight to the template when the window is closed.
    const { mainLineWindowOpen } = await import('../domain/ownerWindow.js');
    const open = await mainLineWindowOpen(OWNER_PHONE);
    const t = open
      ? await sendWhatsAppText({ to: OWNER_PHONE, body: (opts.test ? '(تجربة) ' : '') + ownerMsg, fromStaff: true }).catch((e) => ({ ok: false, error: (e as Error).message } as any))
      : { ok: false, error: 'no 24h window on 4077' };
    let how = t.ok ? 'text' : `text failed: ${(t as any).error ?? '?'}`;
    if (!t.ok) {
      const tp = await sendWhatsAppTemplate({ to: OWNER_PHONE, name: 'staff_notify', language: 'en', params: ['Sheem', 'AI credit ran out ⚠️', 'Shamma and Sheikha are paused until the credit is topped up: console.anthropic.com/settings/billing'], fromStaff: true }).catch((e) => ({ ok: false, error: (e as Error).message } as any));
      how += tp?.ok ? ' → template sent' : ` → template failed: ${(tp as any)?.error ?? '?'}`;
    }
    console.error(`[anthropic] credit alert to owner: ${how}`);
    if (opts.test) return how;
    const { pushToNamed } = await import('./push.js');
    await pushToNamed('Marsha', '⚠️ Sheikha and Shamma are paused', 'The AI credit has run out, so Sheikha and Shamma cannot answer until Sheem tops it up. Please handle anything urgent directly 🙏').catch(() => {});
    console.error(`[anthropic] CREDIT OUT (${status}) — team told`);
    return 'sent';
  } catch (e) { console.error('[anthropic] credit alert failed:', (e as Error).message); return 'error'; }
}

/**
 * Owner, 29 Nov («استخدمنا ٢٠ دولار اليوم»): count what every AI call costs, per Dubai day.
 * Prices per million tokens (input / output / cache read / cache write). At $10 in a day
 * Sheem gets one WhatsApp; the day's total shows in her update.
 */
const PRICE: Record<string, [number, number, number, number]> = {
  'claude-sonnet-5-5': [2, 10, 0.10, 2.5],
  'claude-haiku-5-5': [0.10, 0.50, 0.01, 0.125],
  'claude-opus-5': [5, 25, 0.50, 6.25],
  'claude-opus-5-5': [4, 20, 0.20, 5],
};
export const DAILY_ALERT_USD = 10;
let lastCreditSweep = 0;
export async function recordUsage(model: string, usage: any): Promise<void> {
  try {
    if (!usage) return;
    const p = PRICE[model] ?? PRICE['claude-opus-5']!;
    const inp = Number(usage.input_tokens ?? 0), out = Number(usage.output_tokens ?? 0);
    const cr = Number(usage.cache_read_input_tokens ?? 0), cw = Number(usage.cache_creation_input_tokens ?? 0);
    const usd = (inp * p[0] + out * p[1] + cr * p[2] + cw * p[3]) / 1e6;
    const { pool } = await import('../db/pool.js');
    await pool.query(`CREATE TABLE IF NOT EXISTS ai_usage (day DATE NOT NULL, model TEXT NOT NULL, calls INT NOT NULL DEFAULT 0, usd NUMERIC NOT NULL DEFAULT 0,
      input BIGINT NOT NULL DEFAULT 0, output BIGINT NOT NULL DEFAULT 0, cache_read BIGINT NOT NULL DEFAULT 0, cache_write BIGINT NOT NULL DEFAULT 0, PRIMARY KEY (day, model))`);
    const r = await pool.query<{ total: string }>(
      `WITH up AS (INSERT INTO ai_usage (day, model, calls, usd, input, output, cache_read, cache_write)
         VALUES ((now() AT TIME ZONE 'Asia/Dubai')::date, $1, 1, $2, $3, $4, $5, $6)
         ON CONFLICT (day, model) DO UPDATE SET calls = ai_usage.calls + 1, usd = ai_usage.usd + EXCLUDED.usd,
           input = ai_usage.input + EXCLUDED.input, output = ai_usage.output + EXCLUDED.output,
           cache_read = ai_usage.cache_read + EXCLUDED.cache_read, cache_write = ai_usage.cache_write + EXCLUDED.cache_write RETURNING 1)
       SELECT COALESCE(sum(usd),0)::text AS total FROM ai_usage WHERE day = (now() AT TIME ZONE 'Asia/Dubai')::date`,
      [model, usd, inp, out, cr, cw]);
    const total = Number(r.rows[0]?.total ?? 0) + usd;
    if (total >= DAILY_ALERT_USD) {
      const once = await pool.query(`INSERT INTO app_kv (k) VALUES ($1) ON CONFLICT DO NOTHING RETURNING k`, [`ai_spend_alert_${new Date(Date.now() + 4 * 3600 * 1000).toISOString().slice(0, 10)}`]);
      if (once.rowCount) {
        // Review 3 Dec: not pushed to the owner's WhatsApp (unrequested, technical); it waits for the 5:30 meeting.
        const { queueOwnerDigest } = await import('../domain/ownerTasks.js');
        await queueOwnerDigest('صرف شمّا وشيخة اليوم عالي', `وصل ${total.toFixed(1)} دولار اليوم (التنبيه عند ${DAILY_ALERT_USD}).`).catch(() => {});
      }
    }
    // Owner, 30 Nov: a «credit ran out» note waiting for her meeting must not reach her once the
    // AI answers again; it becomes «رجع» with the times, so the meeting tells the truth.
    if (Date.now() - lastCreditSweep > 600_000) {
      lastCreditSweep = Date.now();
      // Same for today's meeting asks («نشحن رصيد الذكاء الاصطناعي…?») once the AI works again.
      await pool.query(`UPDATE ai_meetings SET data = jsonb_set(data, '{ask}', COALESCE((SELECT jsonb_agg(a) FROM jsonb_array_elements(data->'ask') a
          WHERE a::text NOT LIKE '%رصيد الذكاء%'), '[]'::jsonb))
        WHERE day = (now() AT TIME ZONE 'Asia/Dubai')::date AND jsonb_typeof(data->'ask') = 'array' AND (data->'ask')::text LIKE '%رصيد الذكاء%'`).catch(() => {});
    await pool.query(`UPDATE ai_owner_digest SET headline = 'رصيد الذكاء الاصطناعي رجع ✅',
        details = 'خلص الساعة ' || to_char(created_at AT TIME ZONE 'Asia/Dubai','HH24:MI') || ' ورجع الساعة ' || to_char(now() AT TIME ZONE 'Asia/Dubai','HH24:MI') || '. شمّا وشيخة شغالين.'
      WHERE sent_at IS NULL AND headline = 'رصيد الذكاء الاصطناعي خلص'`).catch(() => {});
    }
  } catch { /* counting must never break a reply */ }
}

/** Today's spend for the owner's update. */
export async function todaySpend(): Promise<{ usd: number; calls: number }> {
  try {
    const { pool } = await import('../db/pool.js');
    const r = await pool.query<{ usd: string; calls: number }>(`SELECT COALESCE(sum(usd),0)::text usd, COALESCE(sum(calls),0)::int calls FROM ai_usage WHERE day = (now() AT TIME ZONE 'Asia/Dubai')::date`);
    return { usd: Number(r.rows[0]?.usd ?? 0), calls: r.rows[0]?.calls ?? 0 };
  } catch { return { usd: 0, calls: 0 }; }
}

/**
 * Owner, 29 Nov: «ابغى تسوي ليميتيشن من عندك». Hard daily limits, enforced here, per Dubai day:
 *   low       (tests, extras like campaign tips, playbook builds) stops at $3 a day
 *   normal / essential (everything the team and customers need) never stop
 * Sheem gets one WhatsApp when the day passes $10.
 */
export type Priority = 'low' | 'normal' | 'essential';
// Owner, 29 Nov («ليش حد!»): Shamma and Sheikha never stop; only extras have a hard stop.
const CAPS: Record<Priority, number> = { low: 3, normal: Number.POSITIVE_INFINITY, essential: Number.POSITIVE_INFINITY };
export function dailyCaps(): Record<Priority, number> { return { ...CAPS }; }
let capCache: { at: number; usd: number } | null = null;
export async function overBudget(priority: Priority): Promise<boolean> {
  try {
    if (!capCache || Date.now() - capCache.at > 30_000) capCache = { at: Date.now(), usd: (await todaySpend()).usd };
    if (capCache.usd < CAPS[priority]) return false;
    const { pool } = await import('../db/pool.js');
    const day = new Date(Date.now() + 4 * 3600 * 1000).toISOString().slice(0, 10);
    const once = await pool.query(`INSERT INTO app_kv (k) VALUES ($1) ON CONFLICT DO NOTHING RETURNING k`, [`ai_cap_${priority}_${day}`]);
    if (once.rowCount) {
      console.error(`[anthropic] daily cap reached for ${priority} ($${capCache.usd.toFixed(2)})`);
      if (priority === 'essential') {
        const { OWNER_PHONE } = await import('../domain/owner.js');
        const { sendWhatsAppText, sendWhatsAppTemplate } = await import('./whatsapp.js');
        const { mainLineWindowOpen } = await import('../domain/ownerWindow.js');
        const capMsg = `🛑 شمّا وشيخة وقفوا لين باجر الصبح، لأننا وصلنا حد الصرف اليومي.`;
        // Night sweep 8 Dec: a text outside the 4077 24-hour window is dropped (131047); use the template then.
        if (await mainLineWindowOpen(OWNER_PHONE)) await sendWhatsAppText({ to: OWNER_PHONE, body: capMsg, fromStaff: true }).catch(() => {});
        else await sendWhatsAppTemplate({ to: OWNER_PHONE, name: 'staff_notify', language: 'en', params: ['شيم', 'حد الصرف اليومي 🛑', capMsg], fromStaff: true }).catch(() => {});
      }
    }
    return true;
  } catch { return false; }
}

export function anthropicEnabled(): boolean {
  return Boolean(config.anthropic.apiKey);
}

/**
 * Generate a short piece of text. Returns the model's plain-text answer, or null
 * if Claude isn't configured or the call fails — the caller decides the fallback.
 * Deliberately minimal (model + max_tokens + system + one user message) so it
 * works on whatever model ANTHROPIC_MODEL names, cheap or flagship.
 */
export async function generateText(args: {
  priority?: Priority;
  system: string;
  prompt: string;
  maxTokens?: number;
  timeoutMs?: number;
  /** Cheaper model for rewrites and short jobs (owner, 3 Dec). Defaults to the main model. */
  model?: string;
}): Promise<string | null> {
  if (!config.anthropic.apiKey) return null;
  if (await overBudget(args.priority ?? 'normal')) return null;
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      signal: AbortSignal.timeout(args.timeoutMs ?? 90000),
      method: 'POST',
      headers: {
        'x-api-key': config.anthropic.apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: args.model ?? config.anthropic.model,
        max_tokens: args.maxTokens ?? 400,
        system: args.system,
        messages: [{ role: 'user', content: args.prompt }],
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      console.error(`[anthropic] ${res.status}: ${body.slice(0, 200)}`);
      void noteApiFailure(res.status, body);
      return null;
    }
    const json = (await res.json()) as { content?: Array<{ type: string; text?: string }>; usage?: unknown };
    void recordUsage(args.model ?? config.anthropic.model, json.usage);
    // The response is a list of content blocks; take the text block(s). Thinking
    // blocks (if the model returns any) carry no `text` and are skipped.
    const text = (json.content ?? [])
      .filter((b) => b.type === 'text' && typeof b.text === 'string')
      .map((b) => b.text)
      .join('')
      .trim();
    return text || null;
  } catch (err) {
    console.error('[anthropic] request failed:', (err as Error).message);
    return null;
  }
}

type Block = { type: string; text?: string; id?: string; name?: string; input?: any };

/**
 * A tool-use loop: Claude may call the given tools (run by `runTool`) before it
 * answers. Returns the final text, or null on failure. Raw REST like generateText.
 */
/** Owner, 12 Dec («كل الفواتير لازم تكون PDF»): a PDF goes to the model as a document, a photo as an image. */
export function mediaBlock(im: { mime: string; data: string }): Record<string, unknown> {
  return im.mime === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: im.data } }
    : { type: 'image', source: { type: 'base64', media_type: im.mime, data: im.data } };
}

export async function generateWithTools(args: {
  priority?: Priority;
  system: string;
  prompt: string;
  tools: Array<{ name: string; description: string; input_schema: Record<string, unknown> }>;
  runTool: (name: string, input: any) => Promise<string>;
  maxTokens?: number;
  maxSteps?: number;
  model?: string;
  /** If set, the model answers by calling this tool; its input is returned as a JSON string. */
  finalTool?: { name: string; description: string; input_schema: Record<string, unknown> };
  /** Photos shown to the model with the prompt (base64). */
  images?: Array<{ mime: string; data: string }>;
}): Promise<string | null> {
  if (!config.anthropic.apiKey) return null;
  if (await overBudget(args.priority ?? 'normal')) return null;
  const model = args.model ?? config.anthropic.model;
  const tools = args.finalTool ? [...args.tools, args.finalTool] : args.tools;
  // Cache the big, stable system prompt (guide + rules + schema) so each step is fast.
  // Owner, 3 Dec (cost): only the stable part (instructions, guide, schema) is cached. Anything after the
  // <<DYNAMIC>> marker (today's facts, the chat) changes every message, so caching it only added cost.
  const [stat, dyn] = args.system.split('\n<<DYNAMIC>>\n');
  const system = dyn != null
    ? [{ type: 'text', text: stat, cache_control: { type: 'ephemeral' } }, { type: 'text', text: dyn }]
    : [{ type: 'text', text: args.system, cache_control: { type: 'ephemeral' } }];
  const first: unknown = args.images?.length
    ? [...args.images.map(mediaBlock), { type: 'text', text: args.prompt }]
    : args.prompt;
  const messages: Array<{ role: 'user' | 'assistant'; content: unknown }> = [{ role: 'user', content: first }];
  const maxSteps = args.maxSteps ?? 8;
  // Owner, 29 Nov: the chat model rejects a forced tool_choice ("type tool/any not supported"),
  // which made every long request (many look-ups) end in "I'm offline". So we never force it:
  // after maxSteps we ask for the answer and allow two grace steps.
  // Owner, 7 Dec: a Sheikha answer was cut off at max_tokens (3000) at 23:50. A cut-off answer is never
  // used half-finished: the same step is asked again once with twice the room (max 8192); if it is still
  // cut off, null is returned so the caller sends its short, complete fallback reply instead.
  // Owner, 7 Dec (later): a review of ALL bookings was longer than 8192 even after the retry, and Marsha
  // got "I can't answer". Third chance: the same step again with an instruction to answer SHORT (most
  // important first, offer the rest), so a big ask always gets a real answer.
  let maxTokens = args.maxTokens ?? 1200, raised = false, stopAsked = false, shortened = false;
  for (let step = 0; step <= maxSteps + 2; step++) {
    const last = step >= maxSteps;
    if (step >= maxSteps && !stopAsked) {
      stopAsked = true;
      messages.push({ role: 'user', content: args.finalTool ? `Stop looking things up. Answer now by calling ${args.finalTool.name}.` : 'Answer now with your final message. No more tool calls.' });
    }
    try {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        signal: AbortSignal.timeout(120000),
        method: 'POST',
        headers: { 'x-api-key': config.anthropic.apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model, max_tokens: maxTokens, system, tools,
          ...(last && !args.finalTool ? { tool_choice: { type: 'none' } } : {}), messages }),
      });
      if (!res.ok) { const body = await res.text(); console.error(`[anthropic] tools ${res.status}: ${body.slice(0, 200)}`); void noteApiFailure(res.status, body); return null; }
      const json = (await res.json()) as { content?: Block[]; stop_reason?: string; usage?: unknown };
      void recordUsage(model, json.usage);
      const content = json.content ?? [];
      const uses = content.filter((b) => b.type === 'tool_use');
      if (json.stop_reason === 'max_tokens') {
        console.error(`[anthropic] tools: answer cut off at max_tokens (${maxTokens})${!raised ? ', retrying with more room' : args.finalTool && !shortened ? ', asking for a shorter answer' : ', giving up'}`);
        if (!raised) { raised = true; maxTokens = Math.min(8192, maxTokens * 2); step--; continue; }
        if (args.finalTool && !shortened) {
          shortened = true; maxTokens = 8192;
          const note = `Your answer was too long and got cut off. Answer again by calling ${args.finalTool.name}, much shorter: at most about 2,500 characters of reply, the most important points first (one short line each). If there is more, end with one line offering the rest in a next message (e.g. "Say *more* for the rest"). Keep only the actions that are really needed.`;
          const lastMsg = messages[messages.length - 1]!;
          if (lastMsg.role === 'user') {
            lastMsg.content = typeof lastMsg.content === 'string'
              ? `${lastMsg.content}\n\n${note}`
              : [...(lastMsg.content as unknown[]), { type: 'text', text: note }];
          } else messages.push({ role: 'user', content: note });
          step--; continue;
        }
        // Still cut off: a plain-text caller keeps the text as before; a final-tool answer (reply +
        // actions) is never used half-finished.
        if (args.finalTool) return null;
      }
      const fin = args.finalTool ? uses.find((u) => u.name === args.finalTool!.name) : undefined;
      const others = uses.filter((u) => !args.finalTool || u.name !== args.finalTool.name);
      // Audit 8 Dec: an answer given in the same turn as other tool calls was returned without running
      // those tools (a party "moved" or a note "saved" that never was). Run them, then ask again.
      if (fin && !others.length) return JSON.stringify(fin.input ?? {});
      if (fin && others.length) {
        messages.push({ role: 'assistant', content });
        const results = [];
        for (const u of uses) {
          if (u === fin) { results.push({ type: 'tool_result', tool_use_id: u.id, content: `Not used yet: read the other results first, then call ${args.finalTool!.name} again.` }); continue; }
          let o: string;
          try { o = await args.runTool(String(u.name), u.input ?? {}); } catch (e) { o = `ERROR: ${(e as Error).message}`; }
          results.push({ type: 'tool_result', tool_use_id: u.id, content: o.slice(0, 20000) });
        }
        messages.push({ role: 'user', content: results });
        continue;
      }
      if (json.stop_reason !== 'tool_use' || !uses.length) {
        const text = content.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('').trim();
        // Answered in plain words instead of the final tool: keep the answer (owner, 29 Nov:
        // a good voice-note reply was thrown away and Sheem got "Shamma is down").
        if (args.finalTool && text && !text.startsWith('{')) return JSON.stringify({ reply: text });
        return text || null;
      }
      messages.push({ role: 'assistant', content });
      const results = [];
      for (const u of uses) {
        let out: string;
        try { out = await args.runTool(String(u.name), u.input ?? {}); } catch (e) { out = `ERROR: ${(e as Error).message}`; }
        results.push({ type: 'tool_result', tool_use_id: u.id, content: out.slice(0, 20000) });
      }
      messages.push({ role: 'user', content: results });
    } catch (err) {
      console.error('[anthropic] tools request failed:', (err as Error).message);
      return null;
    }
  }
  return null;
}

/**
 * Structured output: forces Claude to call one tool and returns that tool's input
 * object (no free-text JSON to parse). Null on failure.
 */
export async function generateStructured(args: {
  priority?: Priority;
  system: string;
  prompt: string;
  tool: { name: string; description: string; input_schema: Record<string, unknown> };
  maxTokens?: number;
}): Promise<Record<string, unknown> | null> {
  if (!config.anthropic.apiKey) return null;
  if (await overBudget(args.priority ?? 'normal')) return null;
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      signal: AbortSignal.timeout(90000),
      method: 'POST',
      headers: { 'x-api-key': config.anthropic.apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: config.anthropic.model, max_tokens: args.maxTokens ?? 1500, system: args.system,
        tools: [args.tool], tool_choice: { type: 'tool', name: args.tool.name },
        messages: [{ role: 'user', content: args.prompt }],
      }),
    });
    if (!res.ok) { const body = await res.text(); console.error(`[anthropic] structured ${res.status}: ${body.slice(0, 300)}`); void noteApiFailure(res.status, body); return null; }
    const json = (await res.json()) as { content?: Block[]; usage?: unknown };
    void recordUsage(config.anthropic.model, json.usage);
    const use = (json.content ?? []).find((b) => b.type === 'tool_use' && b.name === args.tool.name);
    return use && typeof use.input === 'object' ? (use.input as Record<string, unknown>) : null;
  } catch (err) {
    console.error('[anthropic] structured request failed:', (err as Error).message);
    return null;
  }
}
