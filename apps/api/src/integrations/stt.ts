/**
 * Owner, 29 Nov: Sheikha and Shamma must understand voice notes. Speech-to-text via
 * Microsoft Azure Speech (free tier), fast transcription API. The key and region are
 * saved once through the one-time setup page (app_secrets: azure_speech_key,
 * azure_speech_region), never through chat. Without them, voice notes stay
 * "[voice note]" and the assistants say plainly they can't listen yet.
 */
// Read fresh each time (cheap), so a re-saved key works at once. A key with anything but
// letters/digits (e.g. text pasted by mistake) is treated as missing.
async function creds(): Promise<{ key: string | null; region: string | null }> {
  const { getSecret } = await import('../domain/appSecrets.js');
  const raw = String(process.env.AZURE_SPEECH_KEY ?? await getSecret('azure_speech_key').catch(() => null) ?? '').trim();
  const region = String(process.env.AZURE_SPEECH_REGION ?? await getSecret('azure_speech_region').catch(() => null) ?? '').trim().toLowerCase().replace(/\s+/g, '');
  return { key: /^[A-Za-z0-9]{20,100}$/.test(raw) ? raw : null, region: /^[a-z0-9]{3,30}$/.test(region) ? region : null };
}

/** Why voice isn't ready (no secret values, only what is wrong). */
export async function sttStatus(): Promise<{ key: 'ok' | 'missing' | 'wrong_format'; region: string | null; looksLike?: string; length?: number }> {
  const { getSecret } = await import('../domain/appSecrets.js');
  const raw = String(await getSecret('azure_speech_key').catch(() => null) ?? '').trim();
  const c = await creds();
  // What a wrong paste looks like, without revealing it: a link, Arabic text, a region name…
  const looksLike = !raw || c.key ? undefined
    : /^https?:\/\//i.test(raw) ? 'a web link (the Endpoint, not KEY 1)'
    : /[\u0600-\u06FF]/.test(raw) ? 'Arabic text'
    : /^[a-z]+$/i.test(raw) && raw.length < 20 ? 'a short word (maybe the Location/region)'
    : /\s/.test(raw) ? 'several words'
    : 'other text';
  return { key: c.key ? 'ok' : raw ? 'wrong_format' : 'missing', region: c.region, ...(looksLike ? { looksLike, length: raw.length } : {}) };
}

export async function sttReady(): Promise<boolean> { const c = await creds(); return Boolean(c.key && c.region); }

/** Transcribe a WhatsApp voice note (ogg/opus). Gulf Arabic first, English too. */
export async function transcribe(bytes: Uint8Array, mime: string): Promise<string | null> {
  const { key, region } = await creds();
  if (!key || !region) return null;
  try {
    const form = new FormData();
    form.append('audio', new Blob([Buffer.from(bytes)], { type: mime || 'audio/ogg' }), 'voice.ogg');
    form.append('definition', JSON.stringify({ locales: ['ar-AE', 'en-US'] }));
    const r = await fetch(`https://${region}.api.cognitive.microsoft.com/speechtotext/transcriptions:transcribe?api-version=2024-11-15`, {
      method: 'POST', headers: { 'Ocp-Apim-Subscription-Key': key }, body: form, signal: AbortSignal.timeout(45000),
    });
    if (!r.ok) { console.error(`[stt] azure ${r.status}: ${(await r.text()).slice(0, 200)}`); return null; }
    const j = (await r.json()) as { combinedPhrases?: Array<{ text?: string }> };
    const text = (j.combinedPhrases ?? []).map((p) => p.text ?? '').join(' ').trim();
    return text || null;
  } catch (e) {
    console.error('[stt] failed:', (e as Error).message);
    return null;
  }
}
