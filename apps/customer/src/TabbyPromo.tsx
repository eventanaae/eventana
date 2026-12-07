/**
 * Tabby on-site messaging ("promo snippet"), per Tabby's docs:
 * https://docs.tabby.ai/pay-in-4-custom-integration/on-site-messaging
 *
 * - The script (checkout.tabby.ai/tabby-promo.js) is loaded once, lazily, the
 *   first time a snippet is shown.
 * - Only the PUBLIC key + merchant code (from /api/catalogue's `tabbyPromo`) go
 *   to the browser. The API sends `tabbyPromo` only when Tabby is offered, so
 *   nothing renders when Tabby is off.
 * - Re-initialised whenever the price or language changes.
 */
import { useEffect, useId, useState } from 'react';

export interface TabbyPromoConfig {
  publicKey: string;
  merchantCode: string;
  live: boolean;
}

const SCRIPT_SRC = 'https://checkout.tabby.ai/tabby-promo.js';
let scriptPromise: Promise<void> | null = null;

/** Load tabby-promo.js once. A failed load is retried on the next call. */
export function loadTabbyPromoScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.reject(new Error('no window'));
  if ((window as any).TabbyPromo) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_SRC}"]`);
    const s = existing ?? document.createElement('script');
    s.addEventListener('load', () => resolve(), { once: true });
    s.addEventListener('error', () => { scriptPromise = null; reject(new Error('tabby-promo.js failed to load')); }, { once: true });
    if (!existing) {
      s.src = SCRIPT_SRC;
      s.async = true;
      document.head.appendChild(s);
    }
  });
  return scriptPromise;
}

/** AED price as Tabby wants it: a two-decimal string, e.g. "3599.00". */
export function tabbyPrice(fils: number): string {
  return (Math.max(0, Math.round(fils)) / 100).toFixed(2);
}

export function TabbyPromoSnippet({
  config,
  priceFils,
  lang,
  source = 'product',
}: {
  config: TabbyPromoConfig | null | undefined;
  priceFils: number;
  lang: 'en' | 'ar' | string;
  source?: 'product' | 'cart';
}) {
  // Never an id equal to "TabbyPromo": a window.TabbyPromo element would shadow
  // Tabby's constructor (Tabby docs). useId gives ":r1:" — strip to [a-z0-9].
  const rawId = useId();
  const id = `tabby-promo-${rawId.replace(/[^a-zA-Z0-9]/g, '')}`;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!config || !(priceFils > 0)) return;
    let cancelled = false;
    loadTabbyPromoScript()
      .then(() => {
        if (cancelled) return;
        const el = document.getElementById(id);
        const Ctor = (window as any).TabbyPromo;
        if (!el || typeof Ctor !== 'function') return;
        el.innerHTML = '';
        new Ctor({
          selector: `#${id}`,
          currency: 'AED',
          price: tabbyPrice(priceFils),
          lang: lang === 'ar' ? 'ar' : 'en',
          source,
          publicKey: config.publicKey,
          merchantCode: config.merchantCode,
        });
      })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [config?.publicKey, config?.merchantCode, priceFils, lang, source, id]);

  if (!config || failed || !(priceFils > 0)) return null;
  return <div id={id} data-testid="tabby-promo" style={{ marginBottom: 14, minHeight: 20, maxWidth: '100%' }} />;
}
