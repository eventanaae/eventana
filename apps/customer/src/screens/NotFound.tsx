import { useEffect } from 'react';
import { C, fredoka } from '../ui';
import type { Lang } from '../i18n';

const WHATSAPP_URL = 'https://wa.me/971564500777';

/**
 * "Page not found" for a path the site does not have.
 *
 * The static host answers every unknown path with the home document and HTTP
 * 200, so without this an old link (/contact-us, /corporate-events/) or a
 * typo showed the home page under a stray address: a soft 404 that search
 * engines index as a duplicate of the home page. This screen says plainly the
 * page is gone, marks the document noindex, and gives the visitor the two
 * ways forward that matter: the home page and WhatsApp.
 */
export function NotFound({ lang }: { lang: Lang }) {
  const ar = lang === 'ar';
  useEffect(() => {
    document.title = ar ? 'الصفحة غير موجودة | إيفنتانا' : 'Page not found | Eventana';
    let robots = document.querySelector('meta[name="robots"]');
    if (!robots) {
      robots = document.createElement('meta');
      robots.setAttribute('name', 'robots');
      document.head.appendChild(robots);
    }
    robots.setAttribute('content', 'noindex');
    // The home document's canonical would point this stray URL at the home
    // page; a missing page has no canonical.
    document.querySelector('link[rel="canonical"]')?.remove();
  }, [ar]);

  return (
    <main
      dir={ar ? 'rtl' : 'ltr'}
      style={{
        minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center',
        justifyContent: 'center', padding: '32px 24px', textAlign: 'center', background: C.cream,
      }}
    >
      <div style={{ fontSize: 56, lineHeight: 1 }} aria-hidden>🎈</div>
      <h1 style={{ ...fredoka(24, 800), color: C.pinkDeep, margin: '16px 0 8px' }}>
        {ar ? 'هذه الصفحة غير موجودة' : 'This page doesn’t exist'}
      </h1>
      <p style={{ fontSize: 14, color: '#5c5560', maxWidth: 340, margin: '0 0 22px', lineHeight: 1.6 }}>
        {ar
          ? 'الرابط قديم أو فيه خطأ. تقدرين تتصفحين الباقات وتحجزين من الصفحة الرئيسية، أو تكلمينا على واتساب.'
          : 'The link may be old or mistyped. Browse packages and book from the home page, or message us on WhatsApp.'}
      </p>
      <a
        href={ar ? '/ar/' : '/'}
        style={{
          display: 'block', width: '100%', maxWidth: 320, background: C.pink, color: '#fff', borderRadius: 14,
          padding: '13px', fontWeight: 800, fontSize: 15, textDecoration: 'none', marginBottom: 10,
        }}
      >
        {ar ? 'الصفحة الرئيسية' : 'Go to the home page'}
      </a>
      <a
        href={WHATSAPP_URL}
        style={{
          display: 'block', width: '100%', maxWidth: 320, background: '#25D366', color: '#fff', borderRadius: 14,
          padding: '13px', fontWeight: 800, fontSize: 15, textDecoration: 'none',
        }}
      >
        {ar ? 'كلمينا على واتساب' : 'Chat on WhatsApp'}
      </a>
    </main>
  );
}
