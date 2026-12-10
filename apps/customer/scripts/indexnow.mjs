/**
 * Tells Bing (and Yandex, Seznam, Naver…) about new or changed URLs through
 * IndexNow, so they are crawled in hours rather than weeks. ChatGPT search
 * answers from Bing's index, so this is the fastest way for a new landing
 * page to become quotable there.
 *
 * The key is public by design: it is served at
 *   https://eventanauae.com/59df877c37ad94a8b9473c9a8c619abc.txt
 * (apps/customer/public/59df877c37ad94a8b9473c9a8c619abc.txt) and proves the site owns the
 * submission. Rotate it by replacing that file and KEY below together.
 *
 * Usage, after the site is deployed (the key file must be live first):
 *   node apps/customer/scripts/indexnow.mjs                 # every landing URL, en + ar, + home
 *   node apps/customer/scripts/indexnow.mjs <slug> [slug…]  # only these pages, en + ar
 *   node apps/customer/scripts/indexnow.mjs --dry-run       # print the payload, send nothing
 *
 * IndexNow answers 200 or 202 when accepted; 403 means the key file is not
 * reachable yet, 422 means a URL is not on the key's host.
 */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const KEY = '59df877c37ad94a8b9473c9a8c619abc';
const ENDPOINT = 'https://api.indexnow.org/indexnow';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const seo = JSON.parse(readFileSync(join(ROOT, 'src', 'seo.json'), 'utf8'));
const ORIGIN = seo.business.url;
const HOST = new URL(ORIGIN).host;

const keyOnDisk = readFileSync(join(ROOT, 'public', `${KEY}.txt`), 'utf8').trim();
if (keyOnDisk !== KEY) throw new Error('indexnow: public/<key>.txt does not contain the key');

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const slugs = args.filter((a) => !a.startsWith('--'));
const known = new Set(seo.pages.map((p) => p.slug));
for (const s of slugs) if (!known.has(s)) throw new Error(`indexnow: unknown slug "${s}" (not in src/seo.json)`);

const pageUrl = (slug, lang) => `${ORIGIN}/${lang === 'ar' ? 'ar/' : ''}${slug ? `${slug}/` : ''}`;
const chosen = slugs.length ? slugs : ['', ...seo.pages.map((p) => p.slug)];
const urlList = chosen.flatMap((s) => [pageUrl(s, 'en'), pageUrl(s, 'ar')]);
if (!slugs.length) urlList.push(`${ORIGIN}/llms.txt`);

const body = { host: HOST, key: KEY, keyLocation: `${ORIGIN}/${KEY}.txt`, urlList };

if (dryRun) {
  console.log(JSON.stringify(body, null, 2));
  process.exit(0);
}

const res = await fetch(ENDPOINT, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify(body),
});
console.log(`indexnow: ${res.status} ${res.statusText} for ${urlList.length} urls`);
if (res.status !== 200 && res.status !== 202) {
  console.error(await res.text());
  process.exit(1);
}
