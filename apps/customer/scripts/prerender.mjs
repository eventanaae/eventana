/**
 * Bakes real HTML into the built site.
 *
 * WHY THIS EXISTS
 * ---------------
 * The customer app is a client-rendered React SPA. Before this script, every
 * URL on eventanauae.com returned the same 1.8 KB shell:
 *
 *     <title>Eventana</title>  <div id="root"></div>
 *
 * Google can run JavaScript and eventually see the real page, but the crawlers
 * that feed AI answers — GPTBot (ChatGPT), ClaudeBot, PerplexityBot, Amazonbot,
 * Bytespider — fetch raw HTML and do not execute scripts. To all of them
 * Eventana was a company with a name and nothing else: no services, no prices,
 * no service areas, no proof it operates in the UAE at all. Asked to recommend
 * a party organiser in Dubai, an assistant had nothing to quote.
 *
 * This script runs after `vite build` and rewrites each landing URL as a
 * complete HTML document: headings, the offer, real catalogue prices, the
 * service areas with their delivery fees, the FAQ, and JSON-LD describing the
 * business. The React bundle still loads and `createRoot` replaces the markup
 * with the live app, so a human sees exactly what they saw before — this is the
 * same content, stated twice, not a different page shown to crawlers.
 *
 * Both languages are emitted, each at its own URL: English at /<slug>/ and
 * Arabic at /ar/<slug>/ (the home page at / and /ar/). Each document is in one
 * language, with <html lang>, hreflang alternates and a self-canonical, so
 * Google can rank the Arabic page for Arabic searches instead of seeing one
 * mixed-language page. The SPA reads the /ar/ prefix to open in Arabic.
 *
 * Slashless URLs (/kids-birthday) are answered by Render's catch-all rewrite
 * with the home document, which made them duplicates of the home page. Every
 * document therefore carries a tiny inline script that, before anything else
 * runs, replaces a slashless landing URL with its canonical /<slug>/ form.
 *
 * Everything below is derived from src/seo.json. No fact is written here.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const DIST = join(ROOT, 'dist');
const seo = JSON.parse(readFileSync(join(ROOT, 'src', 'seo.json'), 'utf8'));

const { business, areasServed, packages, addOns, themes, pages } = seo;
const ORIGIN = business.url;

/* ------------------------------------------------------------------ */
/* helpers                                                            */
/* ------------------------------------------------------------------ */

const esc = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** JSON-LD must not be able to close its own <script> tag. */
const ld = (obj) =>
  `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;

const aed = (n) => `AED ${n.toLocaleString('en-US')}`;

/**
 * Social preview image.
 *
 * Every theme photo is already a public Cloudinary asset served to the booking
 * flow, so reusing one costs no upload and can never drift from what customers
 * actually see. The default is deliberately a theme that names no licensed
 * character — it is the picture that represents Eventana on every share.
 */
const DEFAULT_IMAGE =
  themes.find((t) => t.name === 'Moon & Stars')?.image ?? themes[0].image;

const imageFor = (page) => page.image ?? DEFAULT_IMAGE;

/** Cloudinary resizes on the URL, so thumbnails cost a fraction of the full file. */
const thumb = (url, w) =>
  url.replace('/image/upload/', `/image/upload/c_fill,w_${w},h_${w},q_auto,f_auto/`);

/** Social-share image: a 1200×630 (1.91:1) smart crop, the size WhatsApp /
 *  Facebook / Instagram / X expect. Declaring the exact dimensions stops the
 *  first-share "no preview" and unpredictable cropping. */
const ogImg = (url) =>
  url.replace('/image/upload/', '/image/upload/c_fill,g_auto,w_1200,h_630,q_auto,f_jpg/');

/**
 * The canonical address of a landing page — note the trailing slash.
 *
 * Each page is written as `dist/<slug>/index.html`. The Render static site
 * carries a catch-all rewrite (`/*` → `/index.html`) so that any path the app
 * owns still boots the app, and that rewrite fires before Render resolves an
 * extensionless path to its directory index: `/kids-birthday` therefore served
 * the home page's markup, while `/kids-birthday/` served the right one. Files
 * with an extension are matched before the rewrite, which is why sitemap.xml
 * and llms.txt were unaffected.
 *
 * Rather than maintain one rewrite rule per page in the Render dashboard, every
 * URL this script emits — canonical, sitemap, internal links, llms.txt — uses
 * the form that resolves correctly on its own.
 */
const pageUrl = (slug, lang = 'en') =>
  `${ORIGIN}/${lang === 'ar' ? 'ar/' : ''}${slug ? `${slug}/` : ''}`;

/** The home page's own copy (seo.json `home`), so / is not a copy of
 *  /party-organizer-dubai/. */
const HOME = seo.home;

/** The one page that carries the full photo gallery. */
const THEMES_SLUG = 'party-themes-dubai';

/* ------------------------------------------------------------------ */
/* structured data                                                    */
/* ------------------------------------------------------------------ */

const openingHoursSpec = business.openingHours.map((h) => ({
  '@type': 'OpeningHoursSpecification',
  dayOfWeek: h.days,
  opens: h.opens,
  closes: h.closes,
}));

/**
 * The business itself.
 *
 * `areaServed` and the UAE address are stated explicitly because two unrelated
 * companies share the name — an agency in Riyadh (eventana.net) and a listing
 * on an Indian wedding site. An assistant that reads this can tell them apart.
 *
 * There is deliberately no `aggregateRating`. Eventana has Google reviews, but
 * schema.org ratings are meant to describe reviews collected by the site that
 * publishes them; restating someone else's on your own pages is exactly what
 * Google's guidelines forbid. When the app's own feedback flow has ratings to
 * report, this is where they belong.
 */
const organisation = {
  '@context': 'https://schema.org',
  '@type': ['LocalBusiness', 'Organization'],
  '@id': `${ORIGIN}/#business`,
  name: business.name,
  alternateName: business.alternateName,
  url: ORIGIN,
  telephone: business.telephone,
  address: {
    '@type': 'PostalAddress',
    streetAddress: business.streetAddress,
    addressLocality: business.addressLocality,
    addressRegion: business.addressLocality,
    addressCountry: business.addressCountry,
  },
  openingHoursSpecification: openingHoursSpec,
  priceRange: business.priceRangeAed,
  currenciesAccepted: business.currency,
  areaServed: areasServed.map((a) => ({ '@type': 'City', name: a.name })),
  image: DEFAULT_IMAGE,
  logo: DEFAULT_IMAGE,
  sameAs: business.sameAs,
  knowsLanguage: ['ar', 'en'],
  description:
    'Eventana Events plans and sets up celebrations across the United Arab Emirates: kids birthday parties, baby showers, gender reveals, graduations, bride-to-be celebrations, adult birthdays, corporate family days and school events. Themed balloon decor and custom backdrops, food stations operated by our own staff, inflatables, entertainers and full styling, delivered, installed and taken down by the Eventana team. Packages start at AED 1,999 and are booked and paid online.',
  makesOffer: packages.map((p) => ({
    '@type': 'Offer',
    name: p.name,
    price: p.priceAed,
    priceCurrency: 'AED',
    availability: 'https://schema.org/InStock',
    itemOffered: {
      '@type': 'Service',
      name: `${p.name} party package`,
      description: `${p.capacity}, ${p.hours} hours, set up and taken down by the Eventana team.`,
    },
  })),
};

const website = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  '@id': `${ORIGIN}/#website`,
  url: ORIGIN,
  name: business.name,
  inLanguage: ['en', 'ar'],
  publisher: { '@id': `${ORIGIN}/#business` },
};

const serviceLd = (page, url, lang) => ({
  '@context': 'https://schema.org',
  '@type': 'Service',
  name: page[lang].headline,
  serviceType: page.en.headline,
  inLanguage: lang,
  url,
  provider: { '@id': `${ORIGIN}/#business` },
  image: imageFor(page),
  areaServed: (page.areaName
    ? [{ '@type': 'City', name: page.areaName, containedInPlace: { '@type': 'Country', name: 'United Arab Emirates' } }]
    : areasServed.map((a) => ({ '@type': 'City', name: a.name }))),
  description: page[lang].description,
  ...(page.priceFromAed
    ? {
        offers: {
          '@type': 'Offer',
          priceCurrency: 'AED',
          price: page.priceFromAed,
          priceSpecification: {
            '@type': 'PriceSpecification',
            minPrice: page.priceFromAed,
            priceCurrency: 'AED',
            valueAddedTaxIncluded: false,
          },
          availability: 'https://schema.org/InStock',
          url,
        },
      }
    : {}),
});

const faqLd = (page, lang) => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  inLanguage: lang,
  mainEntity: page[lang].faq.map((f) => ({
    '@type': 'Question',
    name: f.q,
    acceptedAnswer: { '@type': 'Answer', text: f.a },
  })),
});

const breadcrumbLd = (page, url, lang) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: lang === 'ar' ? 'إيفنتانا إيفنتس' : 'Eventana Events', item: pageUrl('', lang) },
    { '@type': 'ListItem', position: 2, name: page[lang].headline, item: url },
  ],
});

/* ------------------------------------------------------------------ */
/* page body                                                          */
/* ------------------------------------------------------------------ */

const list = (items) => `<ul>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`;

const faqBlock = (faq, heading) =>
  `<h2>${esc(heading)}</h2>` +
  faq.map((f) => `<h3>${esc(f.q)}</h3><p>${esc(f.a)}</p>`).join('');

const priceTable = (lang) => {
  const head = lang === 'ar' ? 'باقات حفلات الأطفال وأسعارها' : 'Kids party packages and prices';
  const rows = packages
    .map((p) => {
      const name = lang === 'ar' ? p.ar : p.name;
      const cap = lang === 'ar' ? p.capacityAr : p.capacity;
      const hrs = lang === 'ar' ? `${p.hours} ساعات` : `${p.hours} hours`;
      return `<li>${esc(name)} — ${esc(aed(p.priceAed))} · ${esc(cap)} · ${esc(hrs)}</li>`;
    })
    .join('');
  return `<h2>${esc(head)}</h2><ul>${rows}</ul>`;
};

const areaTable = (lang) => {
  const head = lang === 'ar' ? 'مناطق التغطية ورسوم التوصيل' : 'Areas we serve and delivery fees';
  const rows = areasServed
    .map((a) => `<li>${esc(lang === 'ar' ? a.ar : a.name)} — ${esc(aed(a.deliveryFeeAed))}</li>`)
    .join('');
  return `<h2>${esc(head)}</h2><ul>${rows}</ul>`;
};

const addOnList = (lang) => {
  const head = lang === 'ar' ? 'إضافات وأسعارها' : 'Add-ons and prices';
  const rows = addOns
    .map((a) => `<li>${esc(lang === 'ar' ? a.ar : a.name)} — ${esc(aed(a.priceAed))}</li>`)
    .join('');
  return `<h2>${esc(head)}</h2><ul>${rows}</ul>`;
};

const contactBlock = (lang) => {
  const head = lang === 'ar' ? 'الحجز والتواصل' : 'How to book';
  const body =
    lang === 'ar'
      ? `<p>اختاري نوع المناسبة والثيم على <a href="${pageUrl('', 'ar')}">${esc(ORIGIN.replace('https://', ''))}</a>، أضيفي الباقات والإضافات، تأكدي من تاريخك، شوفي السعر الإجمالي وادفعي أونلاين — التأكيد فوري. أو تواصلي مباشرة على <a href="tel:${esc(business.telephone)}" dir="ltr">${esc(business.telephoneDisplay)}</a> أو <a href="${esc(business.whatsapp)}">واتساب</a>.</p>`
      : `<p>Pick your celebration and theme at <a href="${ORIGIN}/">${esc(ORIGIN.replace('https://', ''))}</a>, add the packages and extras you want, check your date, see the total and pay online — confirmation is immediate. Or contact us on <a href="tel:${esc(business.telephone)}" dir="ltr">${esc(business.telephoneDisplay)}</a> or <a href="${esc(business.whatsapp)}">WhatsApp</a>.</p>`;
  const hours = business.openingHours[0];
  const hoursLine =
    lang === 'ar'
      ? `<p>ساعات العمل: كل يوم من ${hours.opens} إلى ${hours.closes}.</p>`
      : `<p>Opening hours: every day, ${hours.opens} to ${hours.closes}.</p>`;
  const addr =
    lang === 'ar'
      ? `<p>${esc(business.name)} — ${esc(business.streetAddress)}، ${esc(business.addressLocality)}، الإمارات العربية المتحدة.</p>`
      : `<p>${esc(business.name)} — ${esc(business.streetAddress)}, ${esc(business.addressLocality)}, United Arab Emirates.</p>`;
  return `<h2>${esc(head)}</h2>${body}${hoursLine}${addr}`;
};

/**
 * Themes.
 *
 * The gallery — 31 real photographs — is emitted only on the themes page. On
 * every other page the same themes appear as a sentence with a link, because
 * repeating one image block across fifteen pages reads as duplicate content
 * and would dilute the page that is meant to rank for theme searches.
 */
const themeNames = (lang) =>
  themes.map((t) => (lang === 'ar' ? t.ar : t.name)).join(lang === 'ar' ? '، ' : ', ');

const themeLine = (lang, page) => {
  /* On the themes page the photographs are emitted with bilingual captions.
     English and Arabic are separate documents now, so each carries the grid
     once; the Arabic one adds the theme names as a sentence too. */
  if (page.slug === THEMES_SLUG) {
    return lang === 'ar'
      ? `<h2>الثيمات</h2><p>الثيمات الجاهزة بالعربي: ${esc(themeNames('ar'))}. الصور تحت، وكل ثيم منها مشمول في سعر الباقة بدون رسوم إضافية. وإذا ما لقيتِ ثيمك، فريق التصميم يصمّمه من الصفر برسم تصميم 800 درهم لحفلات الأطفال.</p>${themeGallery('ar')}`
      : themeGallery('en');
  }
  const href = pageUrl(THEMES_SLUG, lang);
  return lang === 'ar'
    ? `<h2>الثيمات</h2><p>40 ثيم جاهز لحفلات الأطفال بدون رسوم إضافية، منها: ${esc(themeNames('ar'))}. <a href="${href}">شوفي كل الثيمات بالصور</a>. وإذا ما لقيتِ ثيمك، فريق التصميم يصممه من الصفر برسم تصميم 800 درهم لحفلات الأطفال.</p>`
    : `<h2>Themes</h2><p>40 ready themes for kids parties at no extra charge, including: ${esc(themeNames('en'))}. <a href="${href}">See every theme with photos</a>. If yours isn't listed, our design team builds it from scratch for an AED 800 design fee on kids parties.</p>`;
};

/**
 * The gallery as structured data.
 *
 * Google Images ranks on the page around a photo as much as on the file, so
 * naming each theme against its image gives 31 captioned entry points that the
 * prose alone does not provide.
 */
const themeListLd = (url) => ({
  '@context': 'https://schema.org',
  '@type': 'ItemList',
  name: 'Eventana party themes',
  url,
  numberOfItems: themes.length,
  itemListElement: themes.map((t, i) => ({
    '@type': 'ListItem',
    position: i + 1,
    item: {
      '@type': 'ImageObject',
      name: `${t.name} party theme`,
      alternateName: t.ar,
      contentUrl: t.image,
      caption: `${t.name} themed party setup by Eventana Events in the UAE`,
      creditText: business.name,
    },
  })),
});

/* The React bundle replaces this markup on hydration; the rule only has to
   hold for the first paint and for anything that renders HTML without JS. */
const THEME_GRID_CSS =
  `<style>.theme-grid{list-style:none;padding:0;display:grid;` +
  `grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}` +
  `.theme-grid figure{margin:0}.theme-grid img{width:100%;height:auto;` +
  `border-radius:12px;display:block}` +
  `.theme-grid figcaption{font-size:.85rem;padding-top:4px}</style>`;

const themeGallery = (lang = 'en') => {
  const note =
    lang === 'ar'
      ? `<p>هذي صور تجهيزات حقيقية من إيفنتانا.</p>`
      : `<p>These are photographs of real Eventana setups. Every theme below is ` +
        `included in the package price at no extra charge, and the final design is ` +
        `tailored to your celebration.</p>`;
  const heading = lang === 'ar' ? 'كل الثيمات بالصور' : 'Every theme, with photos';
  const cards = themes
    .map((t) => {
      /* The alt text carries both languages because this is the only place the
         image is described, and the Arabic name is what a customer searches. */
      const alt = `${t.name} (${t.ar}) themed party setup by Eventana Events in the UAE`;
      return (
        `<li><figure>` +
        `<img src="${esc(thumb(t.image, 600))}" alt="${esc(alt)}" width="600" height="600" loading="lazy" />` +
        `<figcaption>${esc(t.name)} <span lang="ar" dir="rtl">${esc(t.ar)}</span></figcaption>` +
        `</figure></li>`
      );
    })
    .join('');
  return `<h2>${heading}</h2>${note}<ul class="theme-grid">${cards}</ul>`;
};

/** Topic sections (seo.json `sections`): an H2 and a paragraph each, written
 *  for the search a page is meant to answer. */
const topicSections = (c) =>
  (c.sections ?? []).map((s) => `<h2>${esc(s.h)}</h2><p>${esc(s.p)}</p>`).join('');

/** Hand-picked related pages (seo.json `related`), linked with their own
 *  headline as the anchor text, so each page passes weight to its neighbours
 *  in words that match what they rank for. */
const bySlug = new Map(pages.map((p) => [p.slug, p]));
const relatedLinks = (page, lang) => {
  const rel = (page.related ?? []).map((s) => bySlug.get(s)).filter(Boolean);
  if (!rel.length) return '';
  return (
    `<h2>${lang === 'ar' ? 'صفحات ذات صلة' : 'Related pages'}</h2><ul>` +
    rel.map((p) => `<li><a href="${pageUrl(p.slug, lang)}">${esc(p[lang].headline)}</a></li>`).join('') +
    `</ul>`
  );
};

function sectionFor(page, lang) {
  const c = lang === 'ar' ? page.ar : page.en;
  const inc = lang === 'ar' ? 'ما يشمله التجهيز' : "What's included";
  const faqHead = lang === 'ar' ? 'الأسئلة المتكررة' : 'Frequently asked questions';
  return [
    `<h1>${esc(c.headline)}</h1>`,
    `<p>${esc(c.subhead)}</p>`,
    `<p>${esc(c.intro)}</p>`,
    `<h2>${esc(inc)}</h2>${list(c.includes)}`,
    topicSections(c),
    relatedLinks(page, lang),
    priceTable(lang),
    addOnList(lang),
    themeLine(lang, page),
    areaTable(lang),
    faqBlock(c.faq, faqHead),
    contactBlock(lang),
  ].join('');
}

/* ------------------------------------------------------------------ */
/* emit                                                               */
/* ------------------------------------------------------------------ */

const shell = readFileSync(join(DIST, 'index.html'), 'utf8');
if (!shell.includes('<html lang="en">')) {
  throw new Error('prerender: dist/index.html must open with <html lang="en">');
}

const LANGS = ['en', 'ar'];

/**
 * Short links to standalone pages in public/. `_redirects` (Netlify format)
 * lists them, but Render ignores that file and its catch-all rewrite answers
 * /rec and /hatta-festival with the home document. Until the same rules exist
 * as Render redirects, the inline script below sends them on.
 */
const SHORT_LINKS = { rec: '/rec.html', 'hatta-festival': '/hatta-festival.html' };

/**
 * Slashless-URL fix, run inline before the app bundle.
 *
 * Render answers /kids-birthday (no slash) with the home document through its
 * catch-all rewrite, so a crawler saw the home page's title and canonical at
 * a landing URL: a duplicate of the home page. This script sends any known
 * landing path that is not already in canonical form (/<slug>/ or
 * /ar/<slug>/, lower case) to that form, keeping the query string (ad click
 * ids) and the hash. Google follows a script redirect like a server one. On a
 * canonical URL it does nothing; on an app route (/book, /pay/return…) it
 * does nothing.
 */
const redirectScript = () => {
  const slugs = JSON.stringify(pages.map((p) => p.slug));
  return (
    `<script>(function(){try{var S=${slugs},R=${JSON.stringify(SHORT_LINKS)},p=location.pathname,` +
    `l=p.toLowerCase().replace(/\\/index\\.html$/,'').replace(/^\\/+|\\/+$/g,''),a=0;` +
    `if(Object.prototype.hasOwnProperty.call(R,l)){location.replace(R[l]+location.search+location.hash);return}` +
    `if(l==='ar'){a=1;l=''}else if(l.indexOf('ar/')===0){a=1;l=l.slice(3)}` +
    `if(l&&S.indexOf(l)<0)return;if(!l&&!a)return;` +
    `var t='/'+(a?'ar/':'')+(l?l+'/':'');` +
    `if(p!==t)location.replace(t+location.search+location.hash)}catch(e){}})();</script>`
  );
};

/** hreflang alternates: en, ar and x-default (English). */
const alternates = (slug) => [
  `<link rel="alternate" hreflang="en" href="${esc(pageUrl(slug, 'en'))}" />`,
  `<link rel="alternate" hreflang="ar" href="${esc(pageUrl(slug, 'ar'))}" />`,
  `<link rel="alternate" hreflang="x-default" href="${esc(pageUrl(slug, 'en'))}" />`,
];

/** A complete document for one page in one language. */
function render({ slug, lang, copy, image, body, extraLd = [], extraHead = [] }) {
  const url = pageUrl(slug, lang);
  const other = lang === 'ar' ? 'en' : 'ar';
  const img = ogImg(image);
  const head = [
    `<title>${esc(copy.title)}</title>`,
    `<meta name="description" content="${esc(copy.description)}" />`,
    `<link rel="canonical" href="${esc(url)}" />`,
    ...alternates(slug),
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${esc(business.name)}" />`,
    `<meta property="og:title" content="${esc(copy.title)}" />`,
    `<meta property="og:description" content="${esc(copy.description)}" />`,
    `<meta property="og:url" content="${esc(url)}" />`,
    `<meta property="og:locale" content="${lang}_AE" />`,
    `<meta property="og:locale:alternate" content="${other}_AE" />`,
    `<meta property="og:image" content="${esc(img)}" />`,
    `<meta property="og:image:secure_url" content="${esc(img)}" />`,
    `<meta property="og:image:type" content="image/jpeg" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${esc(copy.headline)} — Eventana Events" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(copy.title)}" />`,
    `<meta name="twitter:description" content="${esc(copy.description)}" />`,
    `<meta name="twitter:image" content="${esc(img)}" />`,
    `<link rel="icon" type="image/png" sizes="32x32" href="/icons/favicon-32.png" />`,
    `<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />`,
    `<link rel="manifest" href="/manifest.webmanifest" />`,
    `<meta name="geo.region" content="AE-DU" />`,
    `<meta name="geo.placename" content="Dubai" />`,
    ld(organisation),
    ld(website),
    ...extraLd.map(ld),
    ...extraHead,
  ].join('\n    ');

  return shell
    .replace('<html lang="en">', lang === 'ar' ? '<html lang="ar" dir="rtl">' : '<html lang="en">')
    // Replace the shell's placeholder title and description outright, so no
    // page ever ships two of either.
    .replace(/<title>[\s\S]*?<\/title>/, '')
    .replace(/<meta\s+name="description"[\s\S]*?\/>/, '')
    // The redirect goes right after <meta charset>, ahead of every resource.
    .replace(/(<meta charset="utf-8" \/>)/, `$1\n    ${redirectScript()}`)
    .replace('</head>', `    ${head}\n  </head>`)
    .replace('<div id="root"></div>', `<div id="root"><main>${body}</main></div>`);
}

const langSwitch = (slug, lang) =>
  lang === 'ar'
    ? `<p><a href="${pageUrl(slug, 'en')}" hreflang="en" lang="en" dir="ltr">English version</a></p>`
    : `<p><a href="${pageUrl(slug, 'ar')}" hreflang="ar" lang="ar" dir="rtl">النسخة العربية</a></p>`;

const moreLinks = (lang, exceptSlug) =>
  `<nav><h2>${lang === 'ar' ? 'المزيد من إيفنتانا' : 'More from Eventana'}</h2><ul>` +
  pages
    .filter((p) => p.slug !== exceptSlug)
    .map((p) => `<li><a href="${pageUrl(p.slug, lang)}">${esc(p[lang].headline)}</a></li>`)
    .join('') +
  `</ul></nav>`;

let written = 0;
for (const page of pages) {
  for (const lang of LANGS) {
    const url = pageUrl(page.slug, lang);
    const dir = lang === 'ar' ? join(DIST, 'ar', page.slug) : join(DIST, page.slug);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    const html = render({
      slug: page.slug,
      lang,
      copy: page[lang],
      image: imageFor(page),
      body: langSwitch(page.slug, lang) + sectionFor(page, lang) + moreLinks(lang, page.slug),
      extraLd: [
        serviceLd(page, url, lang),
        faqLd(page, lang),
        breadcrumbLd(page, url, lang),
        ...(page.slug === THEMES_SLUG ? [themeListLd(url)] : []),
      ],
      extraHead: page.slug === THEMES_SLUG ? [THEME_GRID_CSS] : [],
    });
    writeFileSync(join(dir, 'index.html'), html, 'utf8');
    written += 1;
  }
}

/* The home page: its own title, H1 and intro (seo.json `home`), the offer in
   numbers, and a link to every landing page with what it covers. It used to be
   the Dubai page word for word, which left / and /party-organizer-dubai/
   competing as duplicates. */
const homeBody = (lang) => {
  const c = HOME[lang];
  const ar = lang === 'ar';
  const isQuestion = (p) => Boolean(p.question);
  const isArea = (p) => Boolean(p.areaName) && !isQuestion(p);
  const linkList = (ps) =>
    `<ul>${ps
      .map(
        (p) =>
          `<li><a href="${pageUrl(p.slug, lang)}">${esc(p[lang].headline)}</a> — ${esc(p[lang].description)}</li>`,
      )
      .join('')}</ul>`;
  return [
    langSwitch('', lang),
    `<h1>${esc(c.headline)}</h1>`,
    `<p>${esc(c.subhead)}</p>`,
    `<p>${esc(c.intro)}</p>`,
    `<h2>${ar ? 'المناسبات اللي ننظّمها' : 'Celebrations we organise'}</h2>`,
    linkList(pages.filter((p) => !isArea(p) && !isQuestion(p))),
    `<h2>${ar ? 'تنظيم حفلات حسب المنطقة' : 'Party organizers by area'}</h2>`,
    linkList(pages.filter(isArea)),
    `<h2>${ar ? 'أسئلة يسألها الأهل' : 'Questions parents ask'}</h2>`,
    linkList(pages.filter(isQuestion)),
    priceTable(lang),
    areaTable(lang),
    contactBlock(lang),
  ].join('');
};

for (const lang of LANGS) {
  const html = render({ slug: '', lang, copy: HOME[lang], image: DEFAULT_IMAGE, body: homeBody(lang) });
  if (lang === 'ar') {
    mkdirSync(join(DIST, 'ar'), { recursive: true });
    writeFileSync(join(DIST, 'ar', 'index.html'), html, 'utf8');
  } else {
    writeFileSync(join(DIST, 'index.html'), html, 'utf8');
  }
}

/* ------------------------------------------------------------------ */
/* sitemap, robots, llms.txt                                          */
/* ------------------------------------------------------------------ */

/* lastmod is the date a page's content last changed (seo.json `updated`), not
   the build date: a sitemap whose every lastmod is "today" on every deploy
   tells Google nothing, and Google stops trusting the field. Bump `updated` on
   a page when its copy changes. */
const today = new Date().toISOString().slice(0, 10);
const lastmodOf = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d ?? '') ? d : today);
/* Every page in both languages; each entry lists its alternates, which is the
   sitemap form of hreflang. */
const smEntry = (slug, lang, changefreq, priority, updated) =>
  `  <url><loc>${pageUrl(slug, lang)}</loc>` +
  LANGS.map((l) => `<xhtml:link rel="alternate" hreflang="${l}" href="${pageUrl(slug, l)}"/>`).join('') +
  `<xhtml:link rel="alternate" hreflang="x-default" href="${pageUrl(slug, 'en')}"/>` +
  `<lastmod>${lastmodOf(updated)}</lastmod><changefreq>${changefreq}</changefreq><priority>${priority}</priority></url>`;
const sitemap =
  `<?xml version="1.0" encoding="UTF-8"?>\n` +
  `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n` +
  [
    ...LANGS.map((l) => smEntry('', l, 'weekly', '1.0', HOME.updated)),
    ...pages.flatMap((p) => LANGS.map((l) => smEntry(p.slug, l, 'monthly', p.priority, p.updated))),
  ].join('\n') +
  `\n</urlset>\n`;
writeFileSync(join(DIST, 'sitemap.xml'), sitemap, 'utf8');

/* Robots: the AI crawlers are named and allowed explicitly. Several of them
   read only the rule block that matches their own token, so a bare
   `User-agent: *` is not the same as consenting to them by name. */
const robots = `# ${business.name} — ${ORIGIN}
# Search engines
User-agent: Googlebot
Allow: /
User-agent: Bingbot
Allow: /

# AI assistants. Eventana wants to be quotable when someone asks these
# assistants to recommend a party organiser in the UAE.
User-agent: GPTBot
Allow: /
User-agent: OAI-SearchBot
Allow: /
User-agent: ChatGPT-User
Allow: /
User-agent: ClaudeBot
Allow: /
User-agent: Claude-Web
Allow: /
User-agent: PerplexityBot
Allow: /
User-agent: Perplexity-User
Allow: /
User-agent: Google-Extended
Allow: /
User-agent: Applebot
Allow: /
User-agent: Applebot-Extended
Allow: /
User-agent: Amazonbot
Allow: /
User-agent: meta-externalagent
Allow: /
User-agent: cohere-ai
Allow: /

User-agent: *
Allow: /

Sitemap: ${ORIGIN}/sitemap.xml
`;
writeFileSync(join(DIST, 'robots.txt'), robots, 'utf8');

/* llms.txt — a plain-language brief for an assistant that has already reached
   the site. It is a convenience, not a substitute for the indexable pages and
   the JSON-LD above, both of which carry the same facts. */
const llms = `# ${business.name}

> A party and event organiser based in ${business.streetAddress}, ${business.addressLocality}, United Arab Emirates. Eventana plans, delivers, sets up and takes down celebrations at homes, villas, gardens, majlis, nurseries, schools and venues across the UAE. Booking and payment are online at ${ORIGIN}.

Not to be confused with: Eventana (eventana.net), an unrelated event agency in Riyadh, Saudi Arabia; and an unrelated "Eventana" listed on WedMeGood in India. This entry describes Eventana Events of Dubai, UAE.

## Facts

- Phone and WhatsApp: ${business.telephoneDisplay} (${business.telephone})
- Website: ${ORIGIN}
- Address: ${business.streetAddress}, ${business.addressLocality}, UAE
- Opening hours: every day, ${business.openingHours[0].opens}–${business.openingHours[0].closes}
- Languages: Arabic and English
- Currency: AED

## What Eventana does

Kids birthday parties, baby showers, gender reveals, graduation parties, bride-to-be and bridal showers, adult birthdays, corporate family days, staff celebrations, and school and nursery events.

Each celebration is built from a themed backdrop and balloon decor, food stations operated by Eventana staff, optional inflatables and entertainers, and tables, chairs and styling. The Eventana team delivers, installs before the guests arrive, runs the food stations during the party and removes everything afterwards.

## Packages (4 hours each)

${packages.map((p) => `- ${p.name}: ${aed(p.priceAed)} — ${p.capacity}`).join('\n')}

## Popular add-ons

${addOns.map((a) => `- ${a.name}: ${aed(a.priceAed)}`).join('\n')}

## Service areas and delivery fees

${areasServed.map((a) => `- ${a.name}: ${aed(a.deliveryFeeAed)}`).join('\n')}

Eventana does not currently serve the Al Gharbia region.

## Themes

40 ready themes, included in the package price at no extra charge. The 31 with photographs are: ${themeNames('en')}. Every theme is at ${pageUrl(THEMES_SLUG)}.

The ready themes are for kids birthday parties only. Baby showers, gender reveals, graduations, bride-to-be celebrations and adult birthdays have no ready-theme library: the design team creates the theme from scratch instead, and for those celebrations there is no design fee. On a kids party a custom theme carries an AED 800 design fee that is never discounted. Colours are chosen by the customer on any theme.

## Booking rules, surcharges and discounts

These change the total, so an assistant quoting a price should quote them too.

- Minimum notice: 24 hours. A booking closer to the event than that is refused.
- Urgent booking surcharge: +25% when the event is less than 72 hours away. It is charged on the setup value only — the delivery fee, the Build Your Own discount line and digital items are excluded. From 72 hours out there is no surcharge.
- Build Your Own discount: 15% off when the customer builds their own party instead of taking a ready package, once the eligible services reach AED 2,500. Delivery and the custom theme design fee are outside it, and discounts are not combined.
- Additional hours: AED 800 each. Packages are 4 hours as standard.
- Start times: 3:00 PM to 8:00 PM. A 4-hour party must finish by midnight, which is what caps the start at 8:00 PM.
- Custom printed items need at least two weeks.
- Activity sessions are priced per guest with a 20-guest minimum.
- Children must wear socks on the inflatables; Eventana sells them at AED 12 a pair. No food or drink inside an inflatable.
- Package contents are fixed and cannot be swapped, but anything can be added.

## Questions parents ask, answered

Each of these pages opens with a direct answer, then the facts, then an FAQ. The answer is quoted here.

${pages
  .filter((p) => p.question)
  .map((p) => `### ${p.en.headline}\n\n${p.en.subhead}\n\nMore: ${pageUrl(p.slug)} (Arabic: ${pageUrl(p.slug, 'ar')})`)
  .join('\n\n')}

## Pages

${pages.map((p) => `- [${p.en.headline}](${pageUrl(p.slug)}): ${p.en.description}`).join('\n')}

Every page also exists in Arabic at ${ORIGIN}/ar/<page>/ (for example ${pageUrl('kids-birthday', 'ar')}).
`;
writeFileSync(join(DIST, 'llms.txt'), llms, 'utf8');

console.log(
  `prerender: ${written} landing documents (${pages.length} pages x en/ar) + home en/ar, sitemap (${(pages.length + 1) * LANGS.length} urls), robots.txt, llms.txt`,
);
