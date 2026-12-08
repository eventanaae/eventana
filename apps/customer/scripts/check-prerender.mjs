/**
 * Checks the output of scripts/prerender.mjs after `npm run build`.
 *
 * Fails (exit 1) unless every landing page, in English and Arabic, ships its
 * own document: unique <title>, meta description, self-canonical, hreflang
 * en/ar/x-default, the right <html lang>, an <h1> equal to the page headline,
 * the page's intro text, valid JSON-LD with a LocalBusiness and a Service for
 * the page, and an entry in sitemap.xml. Also runs the inline slashless
 * redirect against sample paths.
 *
 *   node apps/customer/scripts/check-prerender.mjs
 */
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const seo = JSON.parse(readFileSync(join(ROOT, 'src', 'seo.json'), 'utf8'));
const ORIGIN = seo.business.url;

const errors = [];
const fail = (m) => errors.push(m);

const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const url = (slug, lang) => `${ORIGIN}/${lang === 'ar' ? 'ar/' : ''}${slug ? `${slug}/` : ''}`;
const file = (slug, lang) => join(DIST, ...(lang === 'ar' ? ['ar'] : []), ...(slug ? [slug] : []), 'index.html');

const targets = [
  { slug: '', copy: seo.home },
  ...seo.pages.map((p) => ({ slug: p.slug, copy: p, page: p })),
];

const titles = new Map();
const descriptions = new Map();
const sitemap = readFileSync(join(DIST, 'sitemap.xml'), 'utf8');
const robots = readFileSync(join(DIST, 'robots.txt'), 'utf8');
if (!robots.includes(`Sitemap: ${ORIGIN}/sitemap.xml`)) fail('robots.txt has no Sitemap line');
if (/Disallow:\s*\/\s*$/m.test(robots)) fail('robots.txt disallows /');

let redirectSrc = null;

for (const t of targets) {
  for (const lang of ['en', 'ar']) {
    const where = `${lang}:/${lang === 'ar' ? 'ar/' : ''}${t.slug}`;
    const f = file(t.slug, lang);
    if (!existsSync(f)) {
      fail(`${where}: missing ${f}`);
      continue;
    }
    const html = readFileSync(f, 'utf8');
    const c = t.copy[lang];
    const count = (re) => (html.match(re) || []).length;

    if (count(/<title>/g) !== 1) fail(`${where}: expected one <title>`);
    if (!html.includes(`<title>${esc(c.title)}</title>`)) fail(`${where}: wrong <title>`);
    if (count(/<meta name="description"/g) !== 1) fail(`${where}: expected one meta description`);
    if (!html.includes(`<meta name="description" content="${esc(c.description)}" />`)) fail(`${where}: wrong description`);
    if (!html.includes(`<link rel="canonical" href="${url(t.slug, lang)}" />`)) fail(`${where}: canonical is not self`);
    for (const l of ['en', 'ar'])
      if (!html.includes(`hreflang="${l}" href="${url(t.slug, l)}"`)) fail(`${where}: no hreflang ${l}`);
    if (!html.includes(`hreflang="x-default" href="${url(t.slug, 'en')}"`)) fail(`${where}: no hreflang x-default`);
    if (!html.includes(lang === 'ar' ? '<html lang="ar" dir="rtl">' : '<html lang="en">')) fail(`${where}: wrong <html lang>`);
    if (!html.includes(`<meta property="og:url" content="${url(t.slug, lang)}" />`)) fail(`${where}: og:url`);
    if (!html.includes('<meta property="og:title"')) fail(`${where}: no og:title`);
    if (count(/<h1>/g) !== 1) fail(`${where}: expected exactly one <h1>, found ${count(/<h1>/g)}`);
    if (!html.includes(`<h1>${esc(c.headline)}</h1>`)) fail(`${where}: <h1> is not the headline`);
    if (!html.includes(esc(c.intro))) fail(`${where}: intro text missing`);
    if (!html.includes('<div id="root"><main>')) fail(`${where}: body not prerendered into #root`);
    if (!/<script type="module"[^>]*src="\/assets\//.test(html)) fail(`${where}: app bundle not loaded (SPA would not boot)`);

    const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => {
      try {
        return JSON.parse(m[1]);
      } catch {
        fail(`${where}: JSON-LD does not parse`);
        return {};
      }
    });
    const types = ld.flatMap((x) => [].concat(x['@type'] || []));
    if (!types.includes('LocalBusiness')) fail(`${where}: no LocalBusiness JSON-LD`);
    if (t.page) {
      const svc = ld.find((x) => x['@type'] === 'Service');
      if (!svc) fail(`${where}: no Service JSON-LD`);
      else if (t.page.areaName && !svc.areaServed?.some((a) => a.name === t.page.areaName))
        fail(`${where}: Service areaServed is not ${t.page.areaName}`);
      if (!types.includes('FAQPage')) fail(`${where}: no FAQPage JSON-LD`);
    }

    if (titles.has(c.title)) fail(`${where}: title duplicates ${titles.get(c.title)}`);
    titles.set(c.title, where);
    if (descriptions.has(c.description)) fail(`${where}: description duplicates ${descriptions.get(c.description)}`);
    descriptions.set(c.description, where);

    if (!sitemap.includes(`<loc>${url(t.slug, lang)}</loc>`)) fail(`${where}: not in sitemap.xml`);

    redirectSrc ??= html.match(/<script>(\(function\(\)\{try\{var S=[\s\S]*?)<\/script>/)?.[1] ?? null;
  }
}

/* The slashless redirect, run against sample paths. */
if (!redirectSrc) fail('inline slashless redirect script not found');
else {
  const run = (pathname, search = '') => {
    let to = null;
    const location = { pathname, search, hash: '', replace: (u) => (to = u) };
    vm.runInNewContext(redirectSrc, { location });
    return to;
  };
  const cases = [
    ['/kids-birthday', '/kids-birthday/'],
    ['/kids-birthday/', null],
    ['/Kids-Birthday', '/kids-birthday/'],
    ['/party-organizer-abu-dhabi', '/party-organizer-abu-dhabi/'],
    ['/ar/kids-birthday', '/ar/kids-birthday/'],
    ['/ar/kids-birthday/', null],
    ['/ar', '/ar/'],
    ['/ar/', null],
    ['/', null],
    ['/book', null],
    ['/pay/return', null],
    // Short links to standalone pages (Render ignores _redirects).
    ['/hatta-festival', '/hatta-festival.html'],
    ['/rec', '/rec.html'],
    ['/REC/', '/rec.html'],
    ['/ar/rec', null],
  ];
  for (const [from, want] of cases) {
    const got = run(from);
    if (got !== want) fail(`redirect ${from}: expected ${want}, got ${got}`);
  }
  if (run('/baby-shower', '?gclid=x') !== '/baby-shower/?gclid=x') fail('redirect drops the query string');
}

if (errors.length) {
  console.error(`check-prerender: ${errors.length} problem(s)\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log(`check-prerender: ${titles.size} documents OK (unique title, H1, text, canonical, hreflang, JSON-LD, sitemap)`);
