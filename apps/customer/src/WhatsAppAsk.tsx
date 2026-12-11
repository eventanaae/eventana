import type { Lang } from './i18n';

/** Eventana's WhatsApp number (+971 56 450 0777), in wa.me form. */
const WA_NUMBER = '971564500777';

/**
 * The WhatsApp message a visitor starts with: names the package (or the
 * party they are booking) and says it came from the website, so the team
 * knows what they are looking at without asking.
 */
export function whatsAppAskUrl(lang: Lang, packageName: string | null): string {
  const text = lang === 'ar'
    ? packageName
      ? `مرحبا! أبي أستفسر عن ${packageName} (من الموقع)`
      : 'مرحبا! أبي أستفسر عن حجز حفلتي (من الموقع)'
    : packageName
      ? `Hi! I'm asking about the ${packageName} (from the website)`
      : "Hi! I'm asking about my party booking (from the website)";
  return `https://wa.me/${WA_NUMBER}?text=${encodeURIComponent(text)}`;
}

/**
 * Owner, 11 Dec: «طرشولي السعر على الواتساب». The ready message names the
 * package and ends with «(من الموقع)», so the API tags the lead
 * 'Website quote' (socialSourceTag in apps/api/src/domain/whatsappLeads.ts)
 * and the team knows which package the price is for.
 */
export function whatsAppQuoteUrl(lang: Lang, packageName: string): string {
  const text = lang === 'ar'
    ? `مرحبا! طرشولي سعر ${packageName} على الواتساب لو سمحتو (من الموقع)`
    : `Hi! Please send me the price of the ${packageName} on WhatsApp (from the website)`;
  return `https://wa.me/${WA_NUMBER}?text=${encodeURIComponent(text)}`;
}

/**
 * "Ask on WhatsApp about this package". WhatsApp is where most parties are
 * actually booked, so a visitor with a question gets a direct line with the
 * context already filled in, rather than leaving the site to find the number.
 */
export function WhatsAppAsk({ lang, packageName, quote = false }: { lang: Lang; packageName: string | null; quote?: boolean }) {
  const ar = lang === 'ar';
  // `quote`: the «send me the price on WhatsApp» button (package pages).
  const asQuote = quote && Boolean(packageName);
  const label = asQuote
    ? ar ? 'طرشولي السعر على الواتساب' : 'Send me the price on WhatsApp'
    : packageName
      ? ar ? 'اسألينا على واتساب عن هالباقة' : 'Ask on WhatsApp about this package'
      : ar ? 'عندج سؤال؟ اسألينا على واتساب' : 'Questions? Ask us on WhatsApp';
  return (
    <a
      href={asQuote ? whatsAppQuoteUrl(lang, packageName!) : whatsAppAskUrl(lang, packageName)}
      target="_blank"
      rel="noopener noreferrer"
      data-testid={asQuote ? 'whatsapp-quote' : 'whatsapp-ask'}
      style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
        width: '100%', boxSizing: 'border-box', border: '1.5px solid #25D366', background: '#fff',
        color: '#128C7E', fontWeight: 800, fontSize: 14, padding: '12px', borderRadius: 14,
        textDecoration: 'none',
      }}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="#25D366">
        <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.3.8 3.2.7.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z" />
      </svg>
      {label}
    </a>
  );
}
