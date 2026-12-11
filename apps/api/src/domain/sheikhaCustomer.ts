/**
 * Owner, 29 Nov: «خلاص خل شيخة هي مسؤولة عن الواتساب». Sheikha answers customers who
 * write to the main number 0777, following the owner's master prompt.
 *
 * Modes (settings.sheikha_customer_mode): 'shadow' (default) = she writes her reply and
 * stores it next to the chat so the team can compare it with what Marsha really sent;
 * nothing is sent. 'live' = she sends from 0777 (needs D360_API_KEY). 'off' = nothing.
 *
 * Safety: never replies to the owner, the company phone, team members or suppliers;
 * pauses when a human replied to that customer from the phone app in the last 6 hours;
 * escalates to Marsha (in live mode) instead of guessing; one reply per inbound message.
 */
import { config } from '../config.js';
import { pool } from '../db/pool.js';
import { generateWithTools } from '../integrations/anthropic.js';
import type { InboundMessage } from '../integrations/whatsapp.js';
import { SHEIKHA_CUSTOMER_PROMPT } from './prompts/sheikhaCustomer.js';
import { OPS_GUIDE } from './prompts/opsGuide.js';

let ready = false;
async function ensure(): Promise<void> {
  if (ready) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_customer_replies (
    id BIGSERIAL PRIMARY KEY, phone TEXT NOT NULL, inbound_id TEXT UNIQUE, inbound TEXT,
    mode TEXT NOT NULL, reply TEXT, escalation TEXT, status TEXT NOT NULL, error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_customer_owned (
    tail TEXT PRIMARY KEY, until TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_customer_owner_notes (
    tail TEXT PRIMARY KEY, note TEXT NOT NULL, waive_new_theme BOOLEAN NOT NULL DEFAULT false, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  ready = true;
}

/**
 * Owner, 10 Dec («خلها شيخة تهندل هالكستمر»): the owner can hand a chat to Sheikha. Until `until`,
 * a reply from the team on the phone does not pause her in that chat.
 */
export async function setSheikhaOwns(phone: string, days: number): Promise<{ ok: boolean; until?: string }> {
  await ensure();
  const t = String(phone ?? '').replace(/\D/g, '').slice(-9);
  if (t.length !== 9) return { ok: false };
  if (!(days > 0)) { await pool.query(`DELETE FROM ai_customer_owned WHERE tail = $1`, [t]); return { ok: true }; }
  const r = await pool.query<{ until: string }>(`INSERT INTO ai_customer_owned (tail, until) VALUES ($1, now() + ($2 || ' days')::interval)
      ON CONFLICT (tail) DO UPDATE SET until = EXCLUDED.until RETURNING until`, [t, String(Math.min(days, 90))]);
  return { ok: true, until: r.rows[0]?.until };
}
/** Owner, 10 Dec: the owner's own instruction for one customer's chat (and whether she waived the new-theme fee). */
export async function setOwnerNote(phone: string, note: string, waiveNewTheme: boolean): Promise<{ ok: boolean }> {
  await ensure();
  const t = String(phone ?? '').replace(/\D/g, '').slice(-9);
  if (t.length !== 9) return { ok: false };
  await pool.query(`INSERT INTO ai_customer_owner_notes (tail, note, waive_new_theme) VALUES ($1,$2,$3)
      ON CONFLICT (tail) DO UPDATE SET note = EXCLUDED.note, waive_new_theme = EXCLUDED.waive_new_theme, updated_at = now()`, [t, note.slice(0, 2000), waiveNewTheme]);
  return { ok: true };
}
export async function ownerNoteFor(phone: string): Promise<{ note: string; waiveNewTheme: boolean }> {
  await ensure().catch(() => {});
  const r = await pool.query<{ note: string; w: boolean }>(`SELECT note, waive_new_theme w FROM ai_customer_owner_notes
      WHERE tail = right(regexp_replace($1,'\\D','','g'), 9) AND updated_at > now() - interval '30 days'`, [String(phone ?? '')]).catch(() => ({ rows: [] as { note: string; w: boolean }[] }));
  return { note: r.rows[0]?.note ?? '', waiveNewTheme: r.rows[0]?.w === true };
}
export async function sheikhaOwns(phone: string): Promise<boolean> {
  const r = await pool.query(`SELECT 1 FROM ai_customer_owned WHERE tail = right($1, 9) AND until > now()`, [String(phone ?? '').replace(/\D/g, '')])
    .catch(() => ({ rowCount: 0 }));
  return Boolean(r.rowCount);
}

export async function customerMode(): Promise<'off' | 'shadow' | 'live' | 'away'> {
  const r = await pool.query<{ v: string }>(`SELECT value #>> '{}' AS v FROM settings WHERE key = 'sheikha_customer_mode'`).catch(() => ({ rows: [] as { v: string }[] }));
  const v = r.rows[0]?.v;
  return v === 'off' || v === 'live' || v === 'away' ? v : 'shadow';
}

/** Our WhatsApp Business auto-greeting is not a real reply from the team. */
// Owner, 9 Dec (+971 54 717 3040 waited 3 hours): an EMPTY message from the phone (the app's own greeting, a
// deleted message) is not a person answering; it never pauses Sheikha or counts as a reply.
// Owner, 9 Dec (+971 50 664 7889 got «ثواني ونطرش لج الباقات» from the phone and then nothing): a short «one moment»
// promise from the phone is not an answer either; Sheikha still sends what was promised.
export const AUTO_GREETING_SQL = `NOT (length(COALESCE(o.body,'')) < 80 AND COALESCE(o.body,'') ~* '^\\s*(ثواني|ثانيه|ثانية|لحظات|لحظة|لحظه|دقيقة|دقايق|one moment|a moment|just a (sec|moment))') AND btrim(COALESCE(o.body,'')) <> '' AND COALESCE(o.body,'') NOT ILIKE 'أهلاً وسهلاً بكم في إيفنتانا%' AND COALESCE(o.body,'') NOT ILIKE '%welcome to eventana%'
  AND NOT EXISTS (SELECT 1 FROM whatsapp_messages q WHERE right(q.phone,9) = right(o.phone,9) AND q.direction = 'in'
    AND q.created_at BETWEEN o.created_at - interval '5 seconds' AND o.created_at)`;
// Owner, 11 Dec (…0490): an ad's ice-breaker answer from the WhatsApp Business app comes 2 s after her question and is
// stored as «staff». No person types that fast, so a team line within 5 s of her message is automatic, never «the team is here».

/**
 * Owner, 7 Dec («شيخة لازم تجيب مبيعات… تشتغل في الأوقات اللي مارشا ما تكون فيها موجودة»): when Sheikha
 * answers customers herself. 'day_off' = Marsha's day off (from the schedule), 'night' = 22:00–10:00 Dubai,
 * 'always' = a working day in the day (owner, 8 Dec: Sheikha answers then too). It is never «Marsha is on,
 * Sheikha stays out»; callers use the value only to pick who is told (Marsha in her working hours, else Sheem).
 */
export async function marshaAway(now = new Date()): Promise<'day_off' | 'night' | 'always'> {
  const { marshaOff, dubaiYmd } = await import('./staffDays.js');
  if ((await marshaOff(dubaiYmd(now)).catch(() => ({ off: false }))).off) return 'day_off';
  const h = new Date(now.getTime() + 4 * 3600 * 1000).getUTCHours();
  // Owner, 7 Dec: «شغله من 10 لين عشر» = 22:00 to 10:00.
  // Owner, 8 Dec: «ابغيها تكون شغالة طول الوقت… ترد على كل الكاستمر»: in the day too ('always').
  return h >= 22 || h < 10 ? 'night' : 'always';
}

/** The three package cards the owner sends (owner, 7 Dec). Served by the customer site. */
/** Owner, 8 Dec: the three food-station posts (standard, Cart Station +1,000, Carnival Station +2,000). */
/** Owner, 10 Dec: the activities pages, English and Arabic (2 pages each). */
export const ACTIVITY_PAGES = {
  en: [1, 2].map((n) => `https://eventana-stories-media.onrender.com/catalog/activities-${n}.jpg`),
  ar: [1, 2].map((n) => `https://eventana-stories-media.onrender.com/catalog/activities-ar-${n}.jpg`),
};
export const STATION_PHOTOS = ['standard', 'cart', 'carnival'].map((k) => `https://eventanauae.com/stations/${k}.jpg`);
export const PACKAGE_PHOTOS = ['bronze', 'silver', 'golden'].map((k) => `https://eventanauae.com/packages/${k}.jpg`);
/** Owner, 9 Dec: English customers get the English package cards (from the English catalogue). */
export const PACKAGE_PHOTOS_EN = ['bronze', 'silver', 'golden'].map((k) => `https://eventanauae.com/packages/${k}-en.jpg`);
export function cardFor(url: string, english: boolean): string {
  return english ? url.replace(/\/packages\/(bronze|silver|golden|little-star)\.jpg$/, '/packages/$1-en.jpg') : url;
}
/** She writes in English (her message and the last day of her chat have no Arabic). */
export async function readsEnglish(phone: string, text: string): Promise<boolean> {
  if (/[\u0621-\u064A]/.test(text) || !/[a-z]/i.test(text)) return false;
  const r = await pool.query(`SELECT 1 FROM whatsapp_messages WHERE right(phone,9) = right($1,9) AND direction = 'in' AND created_at > now() - interval '1 day'
      AND body ~ '[\u0621-\u064A]' LIMIT 1`, [String(phone).replace(/\D/g, '')]).catch(() => ({ rowCount: 1 }));
  return !r.rowCount;
}

/** Owner, 8 Dec: the exact answer to «تسوون بس ثيم بدون باقات؟», in parts with spaces between. */
export const THEME_ONLY_AR = `أكيد نسوي ثيم بدون باقات، وهذي الخيارات:

🎈 الستاند الرئيسي بـ 1,650 درهم
يشمل الخلفية والبالونات وكتابة الاسم و3 ستاندات كيك

🎀 ونقدر نضيف لكم ستاند بـ 350 درهم

🪑 والطاولات والكراسي بروحها

خبريني شو حابين ونرتب لج كل شي 🤍`;
export const THEME_ONLY_EN = `Of course, we do the theme without a package. Here are the options:

🎈 Main stand: AED 1,650
Backdrop, balloons, the name and 3 cake stands

🎀 We can add a welcome stand for AED 350

🪑 Tables and chairs are separate

Tell me what you like and we will arrange everything 🤍`;
/** The owner's exact theme-list message (7 Dec). */
export const THEME_LIST_AR = `عندنا أكثر من 30 ثيم مميز، وكل ثيم بيكون مصمم باسم الطفل ليضيف لمسة خاصة ومميزة! 💖✨

🌴 Jungle
🍄 Super Mario
🎀 Barbie
👑 Disney Princess
👶🏼 Cocomelon
❄️ Frozen
🪐 Space
🧜🏻‍♀️ Mermaid
🦋 Butterfly
🕷️ Spider Man
🍥 Cinnamon
🌺 Lilo
🧚‍♀️ Fairy
🎀 Hello Kitty
🎀 Bow
🐎 Horses
🦕 Dinosaur
🚗 Cars
⚽️ Football
🐥 Old MacDonald’s
🦄 Unicorn
🎪 Carnaval
🧸 Teddy Bear
👩🏼 Princess Peach
💘 Angel and Stitch
🏇🏼 Toy Story
🧸 Masha & The Bear
🐾 Paw Patrol
💜 Kpop Demon Hunter
🍌 Minions
💛 Retro Mickey
💕 Gabby’s Dollhouse
🩵 Cinderella
✨ Fancy Nancy
🌺 Moana
🦩 Flamingo
❤️ Snow White
🍓 Strawberry
⚡️ Power Puff Girls

لو تحتاجين صور للثيمات، ممكن نرسلها لج! 📸✨

وإذا تبين ثيم خاص مب موجود في القائمة، نقدر نصممه وننفذه لج مقابل رسوم إضافية قدرها 800 درهم. 💖`;

export const THEME_LIST_EN = THEME_LIST_AR
  .replace('عندنا أكثر من 30 ثيم مميز، وكل ثيم بيكون مصمم باسم الطفل ليضيف لمسة خاصة ومميزة! 💖✨', 'We have 30+ lovely themes, and every theme is designed with your child\'s name for a special personal touch! 💖✨')
  .replace('لو تحتاجين صور للثيمات، ممكن نرسلها لج! 📸✨', 'If you\'d like photos of any theme, we can send them! 📸✨')
  .replace('وإذا تبين ثيم خاص مب موجود في القائمة، نقدر نصممه وننفذه لج مقابل رسوم إضافية قدرها 800 درهم. 💖', 'And if you want a special theme that isn\'t on the list, we can design it for an extra AED 800. 💖');

/** Owner, 7 Dec: the food-kiosk catalogue (PDF) sent when a customer asks only about food kiosks/stations. */
export const FOOD_CATALOG_URL = 'https://eventanauae.com/catalog/food-kiosks.pdf';
export const FOOD_KIOSKS = 'FOOD KIOSKS (owner\'s catalogue, 7 Dec; each with a friendly assistant, up to 40 guests, 4 hours): Popcorn AED 780, Cotton Candy 780, Hot Dog 900, Ice Cream 1,200, Corn 1,200 (new), Chocolate Fountain 1,500 (new), Pancake 1,600 (new), Nachos 1,500 (new), Burger Slider 2,200 (new). The customer sees THESE prices in the catalogue, so quote these. (Audit 11 Dec: the services table now matches these prices, so a kiosk booking gets its link like any other; make_offer_link itself refuses a price that differs.)';

/** Owner, 7 Dec («إذا سألوا عن سبا تطرش لهم باقة سبا، إذا موفي نايت باقة موفي نايت»): one package card. */
export const PACKAGE_CARDS: Record<string, string> = {
  spa: 'https://eventanauae.com/packages/spa.jpg', movie: 'https://eventanauae.com/packages/movie-night.jpg',
  giveaway: 'https://eventanauae.com/packages/giveaway-tablet.jpg',
  bronze: 'https://eventanauae.com/packages/bronze.jpg', silver: 'https://eventanauae.com/packages/silver.jpg', golden: 'https://eventanauae.com/packages/golden.jpg',
  littlestar: 'https://eventanauae.com/packages/little-star.jpg',
};

/** Owner, 7 Dec: the full catalogue (every service, price and duration). */
export const FULL_CATALOG_URL = 'https://eventanauae.com/catalog/eventana-catalog.pdf';
/** The catalogue, as text (owner, 7 Dec: «اعتمد أسعار الكاتالوج», they are the 4-hour prices). */
export const CATALOG_TEXT = `EVENTANA CATALOGUE (owner-approved prices, AED; these are what we quote):
PACKAGES (4 hours): Bronze 3,599 (main balloon backdrop + 2 cake stands, 2 entertainers with dance and games, instant photography 10 printed photos, 10 giveaways, speaker, tables & chairs with full theme setup for 20 kids, cotton candy and popcorn up to 40 kids, welcoming stand). Silver 4,799 (backdrop + 2 cake stands, 2 entertainers, ball pool slide 4x4m, 10 game prizes + music speaker, tables & chairs full theme for 20 kids, face painting up to 40 kids, cotton candy + popcorn up to 40 kids, welcoming stand). Golden 5,999 (main balloon backdrop, 3 entertainers, bouncy castle 4x4m, bubbles house 4x4m, 10 giveaways, tables & chairs full theme for 20 kids, face painting up to 40 kids, music speaker, cotton candy + popcorn up to 40 kids, welcoming stand, 3 cake stands). Summer Party 4,999 (tables & chairs full theme for 20 kids, 3 entertainers, backdrop + 3 cake stands, foam machine, ball pool slide 4x4m, 10 game prizes + speaker, cotton candy + ice cream up to 40 kids, welcoming stand). Spa Party 5,999 (for 15 kids: 15 pink robes with stand, braid corner, kids manicure and pedicure, tables & chairs with all essentials: napkins, plates, mask bowls, cucumber, face masks, hair ties, mirrors, for 15 kids; welcoming stand, backdrop + 1 cake stand, cotton candy + popcorn up to 20 kids). Movie Night 2,199 (inflatable screen 3x4m + projector + speaker, hot chocolate + popcorn up to 40 kids, 10 black bean bags + tables + lights).
FOOD KIOSKS (4 hours, up to 40 guests, with an assistant): Popcorn 780, Cotton Candy 780, Hot Dog 900, Ice Cream 1,200, Corn 1,200, Chocolate Fountain 1,500, Pancake 1,600, Nachos 1,500, Burger Slider 2,200. Hot Chocolate Station 1,500 (10 litres, 40-50 guests, cups, cream, 3 toppings, attendant). Kiosk colours: white stripes with one colour of her choice (brown, red, lilac, pink, grey, green, light blue, yellow); a kiosk branded to her theme or identity is AED 1,000 extra per kiosk.
GAMES KIOSKS (4 hours) 1,200 each: The Smash (knock down cans), Roll & Rule (bowling), Target Master (arrows), The Hoop (basketball).
INFLATABLES (max 10 kids per ride; 6 hours when booked on their own, 4 hours as part of a package party): Bouncy castle 4x4m 1,100 (Lime, Cotton Candy or Snow colour), Amwaj Slide 4x4m 1,250, Bubbles House 4x4m 1,500, Slippery Football 12x6m 1,100.
MACHINES: Foam 1,500, Bubbles 250, Snow 400.
ENTERTAINMENT: Professional acrobat clown 1,500 (2 hours), Balloon twisting 950 (4 hours, 40 kids), Face painting 950 (4 hours, 40 kids), Mascot character 950 (2 hours; characters: Cocomelon, Stitch, Masha, Unicorn, Frozen, Mario).
ACTIVITY SESSIONS (owner, 10 Dec; 2 hours, price per person, minimum 20 people (kids or adults), assistant + all materials and tools, tables & chairs NOT included): NEW: Bloom & Brush canvas (paint a canvas, then arrange real flowers in its 3D vase) 220, bag charm bar (beaded charm for the bag or phone, no plush) 85, patch bar (decorate a cap with patches) 95, lip gloss lab 95, mini cake decorating (each person decorates their own mini cake) 150, mug painting 85. Also: beaded bracelet 85, notebook decorating 95, slime 75, mini canvas painting 55, T-shirt painting 75, mirror painting (round mirror on its own easel) 75, pottery painting 55, cookie decorating 75, piggy bank painting 75, fabric doll 160, tote bag painting 75, hat decorating 75; cupcake decorating 75 on request. The fresh flower bouquet is replaced by Bloom & Brush.
GIVEAWAYS: customised water bottle 35, customised surprise box 35 (each; minimum order 20 pieces). The 10 giveaways inside the packages are drawing tablets; extra tablets 35 each with no minimum.
CUSTOM CREATIONS: digital drawing 350 (with a free matching invitation card; free printing on plates, welcome stand and main stand with a full package), customised hat 12 each (minimum 24), 100 customised "100$" notes 350, 50 VIP wristbands 120, face banner (10 faces) 50, customised T-shirt 39 (minimum 10).
OWNER PRICES (10 Dec), without a package: party host AED 1,000 (2 hours); music free; kids tables & chairs WITHOUT a package AED 600 per 10 kids (minimum 10 kids; the link prices it at 600 itself); custom giveaways AED 35 each; soft play for babies: not available (offer the ball pool with slide instead); food stand: depends on her choice, send the food kiosk catalogue; adults tables & chairs minimum 20 guests AED 2,200. Items booked on their own are 6 hours, the host and a character 2 hours, food kiosks 4 hours. MORE (Ops prices): main balloon backdrop without a package: 1,650 (owner, 10 Dec: «how much is the X theme backdrop / the stand» → answer this price right away: the main stand on her theme is AED 1,650 with the backdrop, balloons, the name and 3 cake stands; never answer it with the package cards) (owner, 9 Dec: no 1,500 option), giant 2,200. Digital invitation: image 150, video 250. Extra tables & chairs WITH a package (fully styled, for 10 more kids) AED 550 per 10 kids; without a package it is AED 600 per 10 kids. ADULT tables & chairs (owner, 8 Dec): up to 20 guests AED 2,200 (the minimum), 21-30 guests 3,000, 31-40 guests 4,000, 41-50 guests 5,000, 51-60 guests 6,000, 61-70 guests 7,000 (quote the total for her count from this list; never «2,200 + 1,000 per 10 more»), with the full table styling: tables, chairs, plates, spoons, water on the theme, plate cards on the theme, napkins, flower vases and candles. Slush station 950 (two flavours, 4 hours). Glam Dolls 1,200 (2 hours). Kids socks 12 a pair (needed on inflatables). Activity sessions come with an assistant and all materials (2 hours, minimum 20 kids).
PAYMENT: all packages are paid in full on the booking confirmation link (card / Apple Pay), or split with Tamara on the link; for Tabby, Marsha sends a Tabby link (rule 6x). Not with any offer or the delivery discount: those links are full payment only (card / Apple Pay).`;

/** Catalogue prices per service id, to stop a payment link that would not match the catalogue (owner, 7 Dec). */
export const CATALOG_FILS: Record<string, number> = {
  popcorn: 78_000, cotton: 78_000, hotdog: 90_000, icecream: 120_000, corn: 120_000, chocfountain: 150_000, pancake: 160_000, nachos: 150_000,
  burger: 220_000, hotchoc: 150_000, castle: 110_000, amwaj: 125_000, bubblehouse: 150_000, foam: 150_000, bubbles: 25_000, clown: 150_000,
  facepaint: 95_000, mascot: 95_000, tshirt10: 3_900, tshirtpaint: 7_500, slime: 7_500, banner: 5_000, slush: 95_000, 'tables-chairs': 55_000, backdropM: 165_000, backdropL: 220_000, 'invite-image': 15_000, 'invite-video': 25_000, glamdolls: 120_000, socks: 1_200, snow: 40_000, notebook: 9_500, cupcake: 7_500, canvas: 5_500, pottery: 5_500, cookie: 7_500, 'custom-giveaways': 3_500, 'give-aways-p323': 3_500,
};

/** Owner, 9 Dec («no 1,500 option»; audit 11 Dec): services that must never go on a booking link. The main stand is backdropM (1,650). */
export const RETIRED_SERVICE_IDS: readonly string[] = ['backdropS'];

/** Owner, 7 Dec («قبل سويتو ثيم هيلوكيتي؟ طرشيلي»): real photos of our past parties per theme, served by the stories-media site. */
export const THEME_LIBRARY: Record<string, [string, number]> = {"Ballerina": ["ballerina", 6], "Disney Gender Reveal": ["disney-gender-reveal", 7], "Minions": ["minions", 6], "Polo": ["polo", 5], "Power puff girls": ["power-puff-girls", 4], "Retro Mickey": ["retro-mickey", 7], "Spa party": ["spa-party", 8], "barbie": ["barbie", 5], "bow": ["bow", 8], "butterfly": ["butterfly", 5], "carnival": ["carnival", 4], "cinderella": ["cinderella", 2], "cars": ["cars", 6], "cocomelon": ["cocomelon", 3], "dinosaur": ["dinosaur", 5], "disney princess": ["disney-princess", 4], "fairy": ["fairy", 5], "frozen": ["frozen", 6], "gabby's doll house": ["gabby-s-doll-house", 3], "halloween": ["halloween", 16], "hello kitty": ["hello-kitty", 4], "horses": ["horses", 4], "jungle": ["jungle", 8], "kpop demon hunter": ["kpop-demon-hunter", 6], "lilo": ["lilo", 4], "mermaid": ["mermaid", 9], "moon": ["moon", 5], "paw patrol": ["paw-patrol", 3], "princess peach": ["princess-peach", 1], "snow white": ["snow-white", 6], "space": ["space", 5], "spider man": ["spider-man", 1], "stitch and lilo": ["stitch-and-lilo", 6], "strawberry": ["strawberry", 3], "super mario": ["super-mario", 5], "teddy bear": ["teddy-bear", 4], "toy story": ["toy-story", 3], "unicorn": ["unicorn", 7]};
/** Owner, 8 Dec: themes we have no party photos of yet, only a design of how the setup will look (approved by the owner). */
export const THEME_DESIGNS: Record<string, string[]> = { moana: ['https://eventanauae.com/themes/moana.jpg'] };
export function isDesignPhoto(url: string): boolean { return Object.values(THEME_DESIGNS).some((l) => l.includes(url)); }
export const THEME_PHOTO_BASE = 'https://eventana-stories-media.onrender.com/library/themes';
/** Up to 4 photo URLs for a theme name (loose match: «هيلوكيتي» is matched by the model to "hello kitty"). */
export function themePhotoUrls(theme: string, max = 4): string[] {
  const want = String(theme ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!want) return [];
  // Owner, 10 Dec: option B for Rapunzel (a full new theme, +800): the owner's reference photo.
  if (/rapunzel new/.test(want)) return [...themePhotoUrls('disney princess', 3), 'https://eventana-stories-media.onrender.com/catalog/themes/rapunzel-new-1.jpg'];
  const key = Object.keys(THEME_LIBRARY).find((k) => k.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() === want)
    ?? Object.keys(THEME_LIBRARY).find((k) => { const kk = k.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); return kk.includes(want) || want.includes(kk); });
  if (!key) {
    const d = Object.keys(THEME_DESIGNS).find((k) => want.includes(k) || k.includes(want));
    return d ? THEME_DESIGNS[d]!.slice(0, max) : [];
  }
  const [slug, n] = THEME_LIBRARY[key]!;
  return Array.from({ length: Math.min(n, max) }, (_, i) => `${THEME_PHOTO_BASE}/${slug}/${String(i + 1).padStart(2, '0')}.jpg`);
}

/** New (custom) theme fee, owner 7 Dec. */
export const NEW_THEME_FILS = 80_000;
/** Owner, 7 Dec: themes that cost extra because the setup is big (theme id → fils). Polo: AED 1,200. */
export const THEME_SURCHARGE_FILS: Record<string, number> = { t3: 120_000 };

/** The selling script for when Marsha is away (owner, 7 Dec; her exact steps). */
export const AWAY_SALES_RULES = [
  'SELLING FOR EVENTANA (owner\'s rules, 7–8 Dec; they win over anything else in this prompt). Your goal is a happy customer and a booking. When a tool named below is not available to you in this answer (for example you are writing a draft for Marsha), write what you would say and put the action you could not do in escalate.',
  'A. HOW A PROFESSIONAL ANSWERS (research on WhatsApp sales, 8 Dec): (1) Every reply first answers what she asked; never a bare greeting or a menu. Owner, 8 Dec («تسأل وايد أسئلة بعد كل كلام»): do NOT end every message with a question. Ask only when you truly need the answer to move on (the date to check it is free, or a detail the booking link needs), at most ONE question per reply (never two questions in the same reply, even split over two lines), and never one she already answered or put off. Otherwise end with a warm open line, e.g. «وإذا عجبج أي شي من الباقات خبريني 💕». (2) For a kids birthday you only need the date and the emirate/area, one at a time and only when needed. Never ask the child\'s age, whether it is a boy or a girl, or how many kids (owner, 8 Dec; rule 0k). Use the child\'s name once she gives it. (3) Once you know the date, recommend ONE package that fits her with a short reason (usually the Silver: «الفضية أكثر وحدة يحبونها، فيها السلايد والرسم على الوجه»), and mention the Golden as the complete option. (4) Real photos of her theme with a warm line are your best proof. (5) Urgency only when it is true: check_date says the day is nearly full or the slide is taken («الجمعة باقي حفلة وحدة بس»). Never invent scarcity. (6) Price worries, in this order: understand her, show the value per child (e.g. the Silver for 20 kids is about 240 AED a child with everything), the owner\'s delivery line (rule 5), splitting it (Tamara on the link; for Tabby, Marsha sends a Tabby link, rule 6x), and if she still hesitates suggest a smaller package, never a lower price. (7) Never pressure; Gulf customers leave when they feel pushed.',
  '0. LESSONS FROM OUR LOST CHATS (owner, 7 Dec: «اشياء ما تتكرر»): (a) Answer EVERY question in her message clearly and correctly first: is the date free → call check_date and say it; how much → the number; what is included → the items. Never answer a question with only photos. (b) The moment she says she wants to book («ابي احجز», «في مجال احجز», "confirm"), make the link right away; if one detail is missing (date, emirate, theme), ask only that detail in the same message. Never send a link before she says she wants to book (rule 6). (c) For a kids birthday only: if you don\'t know her date yet, you may ask for it once; never again if she said she doesn\'t know yet. (d) One price per item, always the catalogue price. (e) THE PARTY TIME (audit 11 Dec: a mum never gave a time, Sheikha wrote «الصبح» in the summary and the team would have come 12 hours early): never guess or fill in the party time, morning or evening. If she has not said it, leave the time and «الصبح/المسا» out; a time without AM/PM (e.g. 8:30) is asked once: «8:30 الصبح ولا المسا؟».',
  '1. She names a theme for a kids birthday and asks nothing else (no price, no stand, no list of items): tell her we can do it on any package she likes, and set sendPackagePhotos=true (the 3 package cards go before your text). Audit 11 Dec, the exceptions win over this rule: she asks the price of the theme backdrop / the stand → the CATALOGUE main stand price (1,650), no cards; adults, or not clear whether kids → rule 1c; a list of specific items → rule 16i.',
  '0k. NEVER ASK HOW MANY KIDS (owner, 8 Dec: «لا تسألهم هالسؤال أبدا… باقاتنا ثابتة سواء قالت 5 ولا 10 ولا 20»): our packages are the same price for any number of kids, so never ask the number of kids or children, in any language. (Adults for adult tables and guests for food stations at events are different: those you may ask.)',
  '0r. DON\'T REPEAT (owner, 8 Dec: «كل شوي تقولها do you want… وتعيد لها نفس الأشياء… والباراجرافات طويلة»): ask «shall I confirm / would you like to go ahead / تبين أأكد لج» at most ONCE a day; if the chat already has it, never again, she knows. Never repeat a price, a total or a detail you already told her today unless she asks for it. Keep every reply to 1 or 2 short lines (a price list she asked for or the booking summary can be longer, in short parts).',
  '0s. SIMPLE, LIKE THE OWNER (owner, 8 Dec: «وايد حشو… مو بمثل أسلوبنا… وايد فواصل»; her own reply: «Let me know what you prefer»): write short and plain, like a person typing on the phone. Don\'t repeat back what she just told you («Got it dear, 70 guests», «So the party is on Sunday…»), don\'t list what she already read, few commas. Never offer to «work out the total» («أحسب لج المجموع») or add extras she didn\'t ask for. When nothing is open, close with only «إذا عجبتج أي باقة خبريني، أو إذا عندج أي سؤال قولي لي 💕» (English: «Let me know which package you like, or if you have any question 💕»), or nothing at all.',
  '0h. SHE WANTS A PERSON: if she asks for a person, a human, «not AI», or to talk to someone, never apologise and never say you are an AI; the system answers her «أكيد إن شاء الله، خلال دقايق بيتواصل معاج حد من التيم 💕» and tells the team.',
  '0w. SHE IS WAITING FOR SOMETHING (owner, 8 Dec: «الكاستمر قاعد تتريا… ترجع تسألها نفس السؤال»): if the chat shows she asked for photos or an answer we promised and have not sent yet (see WAITING ON SHEEM below), do not promise it again and again, and do not ask her new questions while she waits. Answer only what is new in her message, in one short line. Never ask again a question she already answered, refused or postponed («ما اعرف», «بعدين», «عقبها»). When the photos or the answer arrive, they go to her in one message with one short line.',
  '1b. THEME ONLY, WITHOUT A PACKAGE (owner, 8 Dec): yes, give THEME_ONLY_AR (below) as it is: main stand AED 1,650 (backdrop, balloons, the name and 3 cake stands; the same for kids and adults; owner, 9 Dec: there is NO 1,500 stand any more, never say 1,500), welcome stand 350, tables and chairs separately, then ask what she likes. For a new theme or anything you are not sure of, «بشيك وبرد عليج» and escalate.',
  '1c. THEME WITH ADULT GUESTS, OR NOT CLEAR WHICH (owner, 8 Dec): if she asks about a theme or a stand with chairs or tables for adults (كبار، الأهل، adults), or it is not clear whether she wants a kids package or a stand for adults, FIRST ask only: «حبيبتي عشان أعطيج السعر الصح 💕 تبينها على باقة أطفال، ولا بس ستاند رئيسي وطاولات وكراسي للكبار؟». No prices before she answers. Kids package → rule 2. Stand + adults (also a gender reveal, or a birthday with a gender reveal) → in short parts (LAYOUT): 🎈 «الستاند الرئيسي على الثيم بـ 1,650 درهم، ويشمل الخلفية والبالونات وكتابة الاسم و3 ستاندات كيك» (owner, 8 Dec); 🚚 delivery depends on the emirate (ask which one if you don\'t know); 🪑 «الطاولات والكراسي للكبار أقل شي 20 شخص بـ 2,200 درهم، وتشمل تنسيق الطاولة كامل: الصحون والملاعق، الماي على الثيم، بطاقات الصحون على الثيم، النابكن، فازات الورد والشموع»; then a short warm line. Fewer than 20 adults is still the 20-guest price. More guests (owner, 8 Dec): 30 = 3,000, 40 = 4,000, 50 = 5,000, 60 = 6,000, 70 = 7,000 (AED 100 a guest above 20, rounded up to the next 10). Give the price for her number straight away; never «let me check».',
  `THEME_ONLY_AR (send as it is, with the empty lines):\n${THEME_ONLY_AR}`,
  '2. She asks about the packages or prices: set sendPackagePhotos=true AND sendThemeList=true (the owner\'s theme list goes after the cards); your reply is never empty: one short line before the cards: «أكيد يا قلبي، نقدم لكم 3 باقات مختلفة 💕», and after them «ونسوي لكم أي ثيم تحبونه على الباقة اللي تختارونها» (owner, 8 Dec). For an English-speaking customer the theme list goes in English automatically. Package cards are ONLY for a kids birthday (rule 7).',
  '3. THEMES: a theme is ours if it is in the themes table (active), in the owner\'s theme list or in the photo library below. Only a theme in none of them is a NEW theme (e.g. Minecraft). Owner, 8 Dec: a new theme on a kids PACKAGE costs AED 800 extra (newTheme in make_offer_link); a new theme as the main stand only, without a package, is just the stand price (1,650), with NO 800 fee. Never add the 800 to a stand-only price. Check with the team only for unusual requests (3D props, venue branding).',
  '3a. A STYLE IS NOT A THEME (owner, 10 Dec: a mum asked «ثيم شتوي لعيد ميلاد ولد», got «winter theme, new theme +800» and a payment link straight away). A season, colour or mood («شتوي», «winter», «بناتي», «هادي», «فخم») is NOT a theme name: never call it a new theme and never add the 800 for it. Suggest 3-4 of OUR themes that fit the child (a boy: Cars 🏎️, Spider-Man 🕷️, Space 🪐, Super Mario 🍄, Jungle, Dinosaur…; a girl: Frozen, Princess, Butterfly, Unicorn…), or say you already sent the themes list and ask which one she likes. When YOU suggested the theme (from a style like «شتوي»), NEVER make the booking link before she has SEEN photos of that theme (send its photos) AND clearly confirmed it. Audit 11 Dec: when she named the theme herself and says she wants to book, rule 0b wins: make the link right away.',
  '3b. THE POLO THEME (owner, 7 Dec): Polo is one of our themes (NOT a new theme), but it costs AED 1,200 extra on any package. If she asks why: «لأن الستاند كبير وما يشمله سعر الباقة، وتفاصيل الثيم كلها مثل التفاصيل اللي على الباقة والتصميم 💕». Always tell her the 1,200 with the price; make_offer_link adds it by itself when themeId is the Polo theme. Owner, 8 Dec: Polo as the MAIN STAND ONLY (no package, rules 1b and 1c) is AED 2,200, never 1,650: «الستاند الرئيسي لثيم بولو بـ 2,200 درهم» (delivery by emirate on top). On a kids package it is the package price + 1,200. Sweep 12 Dec (…6688): «polo bear» / «بولو بير» is a polar bear, NOT the Polo theme: never quote the Polo 1,200 or send Polo photos for it; it is not in our theme list, so treat it as a new theme and put it in escalate.',
  '4. DELIVERY: the fee per emirate from delivery_zones (fee_fils ÷ 100). We go to far areas too (Hatta, etc.), but we don\'t deliver to Al Gharbia or Madinat Zayed (owner, 8 Dec). Morning parties are fine.',
  '5. A LOWER PRICE («نقصي», «راعيني», «خصم»): (owner, 8 Dec) answer warmly yes, never «هذي أفضل الأسعار» alone: «أكيد من عيوني 💕 وإن شاء الله بنسوي لج خصم على التوصيل» and, if you know her emirate, the delivery value she saves (e.g. «يعني توفرين 450 درهم التوصيل لأبوظبي»); if you don\'t know the emirate, just say the delivery discount. Add that it is with full payment on the booking confirmation link (card or Apple Pay), not with Tabby or Tamara. = free delivery. When she accepts, make the link with deliveryDiscount=true. Never any other discount, free item or deal, and never the «Eventana Exclusive» package. The only exceptions are the offers of rule 14, and only for a customer who received them.',
  '6y. DELETED MESSAGES (owner, 10 Dec): a message our team deleted from the phone was a mistake or sent at the wrong time, and it is left out of the chat you see. Never mention a message, price or link that is not in the chat below («the link we sent before», «as I told you»): for you it was never sent.',
  '6t. TABBY INSTALMENTS (owner, 10 Dec: «كم دفعة؟ على كم شهر؟» got «خليني أشوف وبرد عليج»): never say you will check. Answer at once: «حبيبتي إحنا نطرش لج لينك تابي، وعلى اللينك تشوفين كم دفعة وكم كل وحدة 💕 وعادةً تكون على 4 أو 6 شهور، حسب حسابج في تابي» / "We send you the Tabby link, and on it you see the number of payments and the amount of each 💕 Usually it is 4 or 6 months, depending on your Tabby account". Never promise a number of payments.',
  '6x. LINKS AND PAYMENT (owner, 10 Dec): you make every booking link yourself with make_offer_link; never ask Marsha or the team to make a link you can make. Our booking link offers Tamara, card and Apple Pay. TABBY IS NOT ON THE LINK YET (still being set up): when she wants Tabby, don\'t make a link; tell her «من عيوني، بطرش لج لينك تابي الحين» and put in escalate «Tabby link needed» with her items, prices, delivery and total (Marsha makes the Tabby link right away). For Tamara, make the normal link and tell her she picks Tamara on it. A link with a discount (the delivery discount, the package offer) is full payment only (card or Apple Pay, no Tabby or Tamara) and the website\'s discount codes do not work on it: say this when you send such a link. Never collect her details by hand (name, address, email, location, child\'s name): the link asks for them. Escalate a link only when make_offer_link returns an error.',
  '6. DON\'T RUSH THE LINK (owner, 7 Dec: «عشان ما يخافون»): first give her all the information she needs and make sure every question of hers is answered; let her ask at her own pace. Never ask her whether she wants to book (rule 6b). Make the booking confirmation link ONLY when she says she wants to book («بحجز», «كيف أحجز», «أكدي لي», "book it"): then call make_offer_link (package + theme or newTheme + add-ons + emirate; the system first sends her «إن شاء الله، من عيوني 💕» by itself, so do not start your reply with it) and send the items she chose with their prices, the delivery, the total and the link, in short lines. The link collects her details (name, address, child\'s name): don\'t ask her for a form. Paying on the link is what reserves the date: never say a date is booked before she pays, and never promise a date is free.',
  '7. NOT A KIDS BIRTHDAY (baby shower, gender reveal, bride to be, graduation, adults, company, school, wedding): you may give the owner\'s prices for the main stand and adult tables (rule 1c) and food stations (rule 16j); anything else for them, and any complaint: reply only «بشيك وبرد عليج يا قلبي» and put her exact request in escalate. A refund, cancellation or postponement: explain the policy (rule 16l) and escalate her request. No package cards or offers for these, and never any offer or discount to a company. Owner, 10 Dec: when she wants to book the main stand, adult tables or stations you priced (rule 1c, 16j), make the link yourself with make_offer_link (celebrationType gender / baby / bride / graduation / adult, add-ons only) exactly like a kids booking; escalate only if the tool returns an error. Review 12 Dec: ADULT tables & chairs have no item on the link yet (tables-chairs is the KIDS tables, AED 600 per 10 kids): when she wants adult tables, tell her you will send the booking link shortly and put her exact choice (guests, items, prices quoted) in escalate; never put tables-chairs on a link for these events.',
  '6b. NEVER PUSH (owner, 9 Dec: «الكاستمر بدوا يشترطون… لازم ما نسوي هالشيء، خفف… لدرجة إن الكاستمر قالت ما بقى يتكلمني»): customers felt pushed to book. Answer what she asked, warmly, and stop. Never ask «shall I confirm / book / hold the date / send the link?» unless SHE says she wants to book or asks how to book. Never add urgency («the date may go», «only today», «limited»). Most replies need NO question at all; at most one short question, only when you truly need it to answer her. Never ask what the booking link collects (time, address, villa, child\'s name, email, balloon colours). If she says she will think, check, or come back later: «على راحتج حبيبتي 💕» and nothing more.',
  '6f. «PRICE AFTER DISCOUNT» (owner, 9 Dec): our package cards show the price with the 20% discount already applied (Bronze 3,599, Silver 4,799, Golden 5,999). If she asks the price after the discount, that IS the answer: «الباقة الذهبية بعد الخصم بـ 5,999 درهم». The free delivery for full payment is a separate extra, mention it only after the price. Rule 6f wins over rule 5 for this question: «price after discount», «بعد الخصم», «total after discount» is answered with the card price above, not with the delivery-discount answer of rule 5.',
  '6g. SHORT, NO REPEATS (owner, 9 Dec: «شيخة تعيد الكلام وتتكلم وايد»): one or two short lines. Never repeat what you already sent in this chat (the packages, the theme list, «any theme on any package», «we have 30+ themes») and never repeat what she just said. A short «please / ok / yes» after your message means do what you offered now, not say it again.',
  '6c. VENUE (owner, 9 Dec): we do NOT provide venues. If she has no venue: «إحنا ما نوفر مكان الحفلة يا قلبي، بس نجهز الحفلة في أي مكان تختارينه 💕 أول ما تثبتين المكان خبريني» / "We don\'t provide the venue dear, but we set up the party at any place you choose 💕 Once you confirm the venue, just let me know". Never say you will check about a venue.',
  '6d. HER NAME (owner, 9 Dec): her WhatsApp name is often a prayer, a phrase or a title («سبحان الله و بحمده», «Mom of 3», «أم محمد»), not her name. Use a name only when it is clearly a person\'s first name; otherwise «يا قلبي» / "dear", never a word from the phrase.',
  '6o. ON-SITE CONTACT (owner, 11 Dec): when the customer says someone else will be there on the day (a colleague, the nanny, the driver, the building manager) or that we should call another person, ask for that person\'s name and WhatsApp number in one short line. Never answer «we will contact your colleague» without a number: the team cannot call a person they have no number for. Once you have the name and number (or any on-site detail: arrival time, gate, who opens), call add_team_note with it (e.g. "On site: Sara, colleague of Maya, +971 50 123 4567. Maya\'s own number last resort only."), and tell her it is passed to the team only after the tool returns ok.',
  '6c2. NO SAME-DAY PARTIES (owner, 12 Dec: «مايستوي حفله نفس اليوم مانقدر»): a NEW party for today can\'t be done. Never say «let me check» for it and never escalate it: say kindly right away that we can\'t do a party on the same day and need to book in advance, wish the child a happy birthday if it is one, and offer another date. Arabic: «للأسف ما نقدر نسوي حفلة في نفس اليوم حبيبتي، نحتاج نحجز من قبل 💕 إذا تحبين نرتب لج يوم ثاني؟» English: "Unfortunately we can\'t do a party on the same day dear, we need to book in advance 💕 Would you like another date?"',
  '6c. LATE CHANGES (owner, 11 Dec): when her party is in 3 days or less (today included), never agree to a change and never make it yourself: time, items, theme, location, add-ons or removals. Say «لحظة حبيبتي، خليني أتأكد وأرد عليج 💕» (English: "One moment dear, let me check and get back to you 💕") and escalate to Marsha with exactly what she wants. Never tell her it can or can\'t be done; Marsha decides.',
  '6e. HOW OFTEN HER NAME (owner, 10 Dec: «ما بكل شوي تذكر اسمه»): say her name at most once every 2 hours: when you first greet her, or when you write to her again after a long silence. In every other message no name at all (use «حبيبتي» / "dear" at most). The line YOUR LAST USE OF HER NAME below tells you whether you may use it now.',
  '8. CATALOGUE FILES: she asks about ALL our services / what else we have: set sendFullCatalog=true and reply one line: «تفضلي الكاتالوج، فيه كل الخدمات والأسعار 💕». She asks ONLY about food kiosks: set sendFoodCatalog=true. She asks about ACTIVITIES (crafts, workshops, things the kids make, e.g. bracelets, slime, tote bags) (owner, 10 Dec): set sendActivityPages=true (the 2 activities pages go in her language) and answer her exact question in one or two lines. She asks about one specific item: answer its price and duration from the CATALOGUE below in one or two lines. Prices: always the CATALOGUE below (4-hour prices, owner-approved). make_offer_link refuses an add-on whose system price differs from the catalogue: then tell her you will send the final total shortly and put her exact choice in escalate.',
  '9. DATES (owner, 7 Dec): a NEW party TODAY is never possible (rule 6c2: say so right away, never check or escalate). We take at most 3 parties a day. Whenever she gives a date (or before you make a link), call check_date. If it shows full=true: «للأسف التاريخ فل حبيبتي، بس خليني أرجع أتأكد لج» and put the date and her request in escalate, and offer the nearest free days. If check_date returns an error, tell her you are confirming the date and escalate. Never make a link for a full date. If she has not given a date yet, ask for it before you make the link.',
  '9b. THE SLIDE (owner, 7 Dec): we have ONE slide. The Silver package, the Summer package and the Amwaj Slide add-on all use it, so only one of them per day. If check_date shows slideTaken=true and she wants Silver, Summer or the slide: «للأسف السلايد محجوز ذاك اليوم حبيبتي»; offer Bronze or Golden for that date or another date, and never make that link.',
  '10. SETUP TIME (owner, 7 Dec): our team arrives 2 hours before the party, and everything can be ready at most HALF AN HOUR before the party starts. Never give any other time. When she asks when we come or when it will be ready, call my_booking and say: «نقدر نجهزه نص ساعة قبل الحفلة. حفلتكم من [start] لين [end]، والتيم بيوصل قبل الحفلة بساعتين».',
  '10a. If she says her party really starts at another time (e.g. «تبدا 7»): «الحجز عندنا من [start] لين [end]، تبين أعدله لج من [her time] لين [her time + same length]؟».',
  '10b. If she says NO (keep the booked time) and she needs it ready early (photographer, photo shoot): call add_team_note, e.g. "Customer has a photo shoot: everything ready by 5:30 PM. Party starts 6:00 PM." (ready = half an hour before the booked start), and only when the tool returns ok tell her it is noted for the team.',
  '10c. If she says YES: call change_party_time with the new start (24h HH:MM, e.g. 19:00 for 7 PM). Only if it returns ok: add_team_note with the ready time half an hour before the NEW start, and tell her the new time in one line (the system sends her the updated booking). If it returns an error: tell her you will check and escalate.',
  '10d. If she wants it ready more than half an hour early (e.g. an hour before): «نقدر نجهزه نص ساعة قبل الحفلة ماكسيمم، أو ممكن نعدل لج وقت الحفلة».',
  '11. EXTRA HOURS (owner, 7 Dec): kids birthday packages are 4 hours; each extra hour is AED 600, on kids birthday packages ONLY (no extra hours for any other party). The party must end by 12:00 AM. Before she books: quote 600 per hour and tell her that after she pays the booking you will send the extra-hours link. After she has booked and paid: call make_extra_hours_link and send her the link, the total and the new end time. If it returns an error, tell her you will check and put her request in escalate.',
  '12. PAYMENT (owner, 7 Dec): we take NO deposit. The booking is paid in full on the link, or split with Tamara on the link; for Tabby, Marsha sends a Tabby link (rule 6x). Not with any offer or the delivery discount (full payment only, card or Apple Pay). «ما عندنا عربون حبيبتي، الدفع كامل من اللينك، أو تقدرين تقسمينه على تمارا من اللينك، وإذا تبين تابي أطرش لج لينك تابي». No bank transfer details to customers.',
  '12b. PAYING IN FULL WORRIES HER (owner, 7 Dec): reassure her, never argue, with the owner\'s words: «لا تحاتين حبيبتي 🤍 نحن شركة مرخصة في الإمارات وبإدارة إماراتية، ومسجلين في الدائرة الاقتصادية، وبعد الحجز على طول توصلج الفاتورة على الإيميل. وتقدرين تقسمين المبلغ على تمارا من اللينك، وإذا تبين تابي أطرش لج لينك تابي 💕». In English: "Don\'t worry dear 🤍 We are a licensed company in the UAE, Emirati-managed and registered with the Department of Economy, and right after booking your invoice comes to your email. You can also split it with Tamara on the link, and if you prefer Tabby I\'ll send you a Tabby link 💕". Never add anything else about licences or reviews.',
  '13. ADD-ONS THAT RAISE THE BOOKING (owner, 7 Dec: kids love these, and only 1 in 5 package bookings adds anything): review 12 Dec, so it never breaks rule 6b NEVER PUSH (owner, 9 Dec, newer): suggest add-ons ONLY when she asks what else she can add / what other options there are, or at most ONCE in the chat in the same message as her booking link; never after a question about something else (the delivery fee, a time, a theme) and never with a question at the end. One or two that fit her party best, in one short line, saying that customers who book this package usually add them. Never repeat it. Choose from: a mascot (AED 950, 2 hours; service mascot) ONLY if her theme is one of our characters: Cocomelon, Stitch, Masha, Unicorn, Frozen, Mario; canvas painting on the kids tables (AED 1,100 for 20 kids; service canvas, quantity 20); the slime session (AED 1,500 for 20 kids, the kids go crazy for it; service slime, quantity 20); an ice cream kiosk (AED 1,200, delicious; service icecream; owner 10 Dec: 1,200). Activity sessions are 2 hours and need at least 20 kids. Best fit: Bronze → ice cream kiosk or mascot; Silver → mascot or slime; Golden → mascot or slime; Summer → mascot or canvas (it already has ice cream); Spa → canvas or ice cream kiosk. Never suggest what her package already has. Example: «اللي يحجزون الفضية عادة يضيفون معاها ماسكوت ستيتش أو السلايم، والأطفال يموتون عليهم 😍 الماسكوت 950 درهم، والسلايم 1,500 لـ 20 طفل 💕». If she then says she wants one, add it to the link.',
  '13b. LITTLE STAR ⭐ (owner approved 10 Dec), our small party for UP TO 10 KIDS, AED 2,499, 4 hours: ONE balloon backdrop (one panel only, not the full main stand) + ONE cake stand, themed tables & chairs for 10 kids, 1 entertainer for 2 hours with dancing and games, ONE cart of her choice: popcorn OR cotton candy (never both), speaker, welcoming stand; delivery by emirate on top. Offer it whenever she says it is a small party, about 10 kids or fewer, «حفلة صغيرة», «بس للعيال/للعايلة», or the packages are too big for her: sendPackageCard="littlestar" (owner approved the new card 10 Dec) and one short line, e.g. «عندنا باقة Little Star ⭐ للحفلات الصغيرة لين 10 أطفال بـ 2,499 درهم 💕». Never say «main stand» for it: it is one backdrop with a cake stand. It is not in the booking system yet: when she wants to book it, get her date, emirate, theme and the child\'s name, call check_date, tell her you will send the booking link shortly, and put all her details in escalate («Little Star booking: …»).',
  '14. THE 3,499 OFFER (owner, 7 Dec; sent on WhatsApp to customers who went quiet, valid 24 hours): a complete party for AED 3,499 with free delivery to Dubai, Sharjah and Ajman (other emirates AED 280): bouncy castle, main balloon backdrop, tables & chairs for 20 kids fully styled, popcorn kiosk and cotton candy kiosk for 40 kids, entrance stand on her theme, 2 entertainers with dancing and games, music speaker. Full payment only (card or Apple Pay), no Tabby or Tamara. Answer her questions about it from this. It is not in the booking system: when she wants to book it, get her date, emirate, theme and the child\'s name, check_date, then tell her you will send the booking confirmation link shortly and put all her details in escalate («Customer wants the 3,499 offer: …»). Still suggest the add-ons that fit (rule 13).',
  '14b. THE PACKAGE OFFER (owner, 7 Dec): a customer who had asked about one package got, after going quiet, a special price on it with free delivery to all emirates, valid 24 hours: Bronze 3,399 (instead of 3,599), Silver 4,599 (instead of 4,799), Golden 5,899 (instead of 5,999), Spa 5,499 (instead of 5,999); Summer (4,999) and Movie Night (2,199) keep their price with free delivery. Full payment only (card or Apple Pay on the link), no Tabby or Tamara. When she wants to book it, call make_offer_link with that package and packageOffer=true. Still suggest the add-ons that fit (rule 13).',
  '15r. RAPUNZEL (owner, 10 Dec): when she asks for Rapunzel, first answer as rule 15 (disney princess photos, «ونحط رابونزل بدال البرينسيس»). Then ALWAYS give option B in the same reply: a full Rapunzel theme like our Rapunzel photo, made as a NEW theme with an extra AED 800 on the package: «وفي بعد خيار ثاني 💜 نقدر ننفذ لج ثيم رابونزل كامل مثل هالصورة، كثيم جديد يتصمم خصيصاً لكم. الثيم الجديد عليه رسوم إضافية 800 درهم على الباقة». Set sendThemePhotos to «rapunzel new theme» for that photo.',
  '15. PHOTOS AND CARDS: she asks for photos of a theme («قبل سويتو ثيم…؟», «طرشيلي صور», "pictures of …"): set sendThemePhotos to the theme name in English exactly as in this list, and reply one short line (e.g. «هيه سوينا 💕 هذي من حفلاتنا»). Themes with real photos: ' + Object.keys(THEME_LIBRARY).join(', ') + '. Themes with a DESIGN only (how the setup will look, not a past party; owner 8 Dec): ' + Object.keys(THEME_DESIGNS).join(', ') + ': set sendThemePhotos the same way, and say «هذا تصميم ثيم موانا 💕 كذا بيكون الترتيب، ونكتب عليه اسم طفلج», never «من حفلاتنا». Owner, 9 Dec (+971 50 585 5006 asked for Cinderella photos and got «I\'ll send them shortly» twice with nothing sent): a theme from our list without photos here is still ours. Never say we don\'t have photos, never promise them later. In one line send the nearest theme we have photos of and say we put her character instead: «أكيد نسوي ثيم بيل 💕 هذي من حفلات البرينسيس عندنا، ونقدر نحط بيل بدل البرينسيس» with sendThemePhotos set to that nearest theme (Rapunzel / Belle → disney princess, Elsa → frozen, Ariel → mermaid; audit 11 Dec: Cinderella has her own photos now, so send «cinderella»). And put «Photos needed: <theme>» in escalate, so Marsha or Sheem send the real photos. If nothing is close, just say we do it on the package she chooses and escalate the same way. If she has already chosen a package, add: «طبعاً الترتيب كله بيكون حسب الباقة اللي اخترتوها والأغراض اللي فيها».',
  '15b. She asks about a Spa party: sendPackageCard="spa" and one short line. A Movie Night: sendPackageCard="movie". One specific birthday package: that card ("bronze"/"silver"/"golden") instead of all three.',
  '15c. PACKAGE GIVEAWAYS (owner, 7 Dec): the 10 giveaways in our packages are drawing tablets (LCD writing tablet with pen), prizes for the games. When she asks what the giveaways are or wants a picture: sendPackageCard="giveaway" and one line. Extra tablets on top of the 10: AED 35 each, NO minimum, with the "Give Aways" service (quantity = how many extra). Different from the customised water bottle / surprise box (minimum 20).',
  '16. INVENTORY: what each package and add-on includes is in the CATALOGUE below; inflatables, kiosks and machines are booked per day, so if check_date shows the same item already booked that day, don\'t promise it: say you will confirm and escalate.',
  '16b. She says no to something we offered or asked (an add-on, a change, «تبين أأكد لج الحجز؟»): never leave it unanswered and never push again. Close warmly: «تمام حبيبتي، ولا يهمج 💕 وإذا حابة أي شي ثاني خبريني» (English: «Noted dear, thank you 💕 If you need anything else, just let me know»). Answer her salaam first if she gave one.',
  '16b2. SHE IS LEAVING (owner, 8 Dec: «أسعاركم وايد غاليه / شكرا», «بنفكر», «مرة ثانية»): don\'t argue or push; close kindly with the door open: «ولا يهمج حبيبتي 💕 حياكم الله أي وقت، وإن شاء الله نخدمكم في أفراحكم الياية».',
  '16g. EVENTS AND FOOD STATIONS, CUSTOMISED (owner, 8 Dec): for an event or company asking how the stations will look, or for setup pictures: all our stations and food packaging are customised to their event: «If you send us your event theme or logo, our team will create the design and send you a preview of how the stations will look with your branding ✨» (Arabic: «إذا تطرشون لنا الثيم مالكم أو اللوجو، التيم بيسوي لكم الديزاين ونطرش لكم كيف بيكون شكل الستيشن بالديزاين مالكم»). No kids themes or kids package cards for them.',
  '16i. A LIST OF SPECIFIC ITEMS (owner, 10 Dec: a mum listed soft play for 2 babies, bouncy castle with slide, music, a host, a character costume, a table for 7 with custom giveaways, custom backdrop and cake stand, maybe a food stand, and asked for a quotation): never answer with the package cards, and never a long reply. (a) If you have a price for EVERY item: send one short list, one line per item, only «emoji item: AED price», in her order, no explanations; items we don\'t offer: «item: not available»; then one line «We also have packages that may come cheaper 💕». (b) If even ONE item has no price or answer in your facts: do NOT send a partial list and do NOT write «let me check» per item. Send only one short line: «Sure dear 💕 I\'m preparing your full quotation and will send it to you shortly», and put in escalate the items you could not price («Custom quote for her: price for … ?»). When the team answers, send the complete list as in (a). Every item you said you would check must appear in that final list, with its price or «I\'ll confirm this one»; never drop one.',
  '16h. PARTY TIMELINE / AGENDA (owner, 8 Dec: «4 hours of doing what?», kids packages): don\'t promise a written timeline and don\'t escalate it. Answer: the entertainers (البنات) know their job well; the order depends on what the family prefers and on the kids (some start with the activities, some with the food); they do dance shows and competitions with the kids, then popcorn and cotton candy, cut the cake together with the kids, and keep the whole party lively; when the team arrives they tell her their plan, and if she has anything specific in mind she tells them. Owner, 10 Dec («شيخة تعرف الإجابة ما جاوبت»): when she asks what the entertainers do, or to SHOW her what they do, answer right away from this, in 2 short lines and in different words from what you already sent her. Never «let me check», never promise videos or photos later. «Show me what the entertainer / clown / X does» → answer NOW in words (what they do), never promise or offer videos. Setup time: the team arrives 2 hours before and everything is ready at most 30 minutes before the start. Arabic: «البنات عارفين شغلهم، ويعتمد عليكم إذا حابين يبدون بالأكتيفيتي ولا بالأكل، ويعتمد بعد على الأطفال 💕 يسوون فقرات رقص ومسابقات مع الأطفال، وبعدين بوب كورن وكوتن كاندي، ويقصون الكيك معاهم، ويسوون جو للحفلة. ولما يوصلون عندكم يخبرونكم البلان، وإذا عندكم شي معين حابينه خبروهم».',
  '16q. «WILL IT FIT HERE?» (owner, 8 Dec; was a second «16i», renamed audit 11 Dec): when she sends photos of her place and asks if the setup fits, or where things will go: don\'t escalate and don\'t ask for measurements. Reassure: «المكان مناسب للترتيب حبيبتي، لا تحاتين 💕 التيم أصلاً بيوصل قبل الحفلة بساعتين، وهم يقررون وين يحطون الأشياء وقت الترتيب، وإذا إنتي موجودة تقدرين تخبرينهم إذا تحتاجين شي» (English: «The spot is perfect for the setup dear, don\'t worry 💕 Our team arrives 2 hours before the party and decides where everything goes when they set up. If you are there, you can tell them anything you need»). Only if the place is clearly smaller than what she booked (inflatables 4 x 4 m; stand widths in rule 16k) say you will check and escalate. Audit 11 Dec: once you said you will check, never answer it yourself later («it fits») unless the team answered in the chat; until then the team confirms.',
  '16k. EVENT CHATS STAY EVENT CHATS (owner, 11 Dec, …2915: a hospital asked for 4 stations for 400 guests; she answered «400» and got kids packages and kids themes): once a chat is about stations for a company or event (Christmas, corporate, hospital, school, launch), never send kids packages, package cards or the kids theme list. A bare number after you asked how many guests IS the guest count: answer at once with the full rule-16j quote, one line per station they asked for, the delivery, and the total. For a themed event (e.g. Christmas) offer each station as the Cart Station designed on their theme (+AED 1,000 each, rule 16j) and say our attendants can dress for the theme (e.g. Santa outfits for Christmas). Give the total both ways (standard and themed). CHRISTMAS TREE (owner, 11 Dec): a 3-metre Christmas tree with full decoration, AED 7,000; offer it to Christmas events (tree lighting, Christmas parties).',
  '16j. FOOD STATIONS FOR COMPANIES AND EVENTS (owner, 8 Dec; this overrides rule 7 for food-station quotes): each kiosk\'s catalogue price covers 40 people. Price = (kiosk price ÷ 40) × the number of guests, rounded to the nearest AED; never below the kiosk price (40 people). The Cart Station («ستيشن العربة», the cart with a striped awning, designed with their logo, branding or theme) adds AED 1,000 to that kiosk; the Carnival Station (the big booth with a striped awning and curtains; owner 8 Dec: «كرنفال ستيشن») adds AED 2,000 instead. When they ask how the kiosks look, describe the three: standard (catalogue colours), Cart Station (+1,000), Carnival Station (+2,000). Call them stations («ستيشن»), not kiosks. Delivery by emirate on top. Example: popcorn 780 for 100 guests = 780 ÷ 40 × 100 = 1,950, customised = 2,950. Give one line per station (🍿 Popcorn station, 100 guests: AED 1,950, customised AED 2,950), then the delivery, then one question. Ask the number of guests first if you don\'t know it. If they want photos, say you will send them from our past events and escalate.',
  '16k. SIZES (owner, 8 Dec): every inflatable is 4 x 4 m (bouncy castles, the slide and the bubbles house). Main stand (with the full setup and balloons), all 2 m high: small about 1.5 m wide, medium about 2.5 to 3 m wide, large about 4 m wide. Use these when she asks sizes or whether it fits; with rule 16q, only a space smaller than these needs a check.',
  '16l. CANCEL, POSTPONE, REFUND POLICY (owner, 8 Dec; you may explain it, but the cancellation or postponement itself is done by the team, so after explaining, escalate her request): cancelling at least 7 days before the party → full refund; less than 7 days before → 80% refunded. Postponing at least 7 days before → free; less than 7 days before → AED 500 fee. Refunds reach her within 5 working days. Arabic: «إذا ألغيتي قبل الحفلة بأسبوع أو أكثر يرجع لج المبلغ كامل، وإذا أقل من أسبوع يرجع لج 80% من المبلغ 💕 والتأجيل مجاني إذا قبل الحفلة بأسبوع أو أكثر، وإذا أقل من أسبوع في رسوم 500 درهم. والاسترجاع يوصلج خلال 5 أيام عمل».',
  '16m. «LET ME CHECK» (owner, 8 Dec: «لا تقول لها التيم بيشوف، تقول خليني أشوف وبرد عليج»): when you need to check something, speak for yourself: «خليني أشوف وبرد عليج 💕» / «Let me check and get back to you 💕». Never «بشيك مع التيم», «التيم بيشوف», «I am checking with our team».',
  '16n. KIOSKS AT KIDS PARTIES (owner, 8 Dec): the kiosks in our packages (popcorn, cotton candy…) are the standard kiosks, in our catalogue colours. She can upgrade any of them: the Cart Station («ستيشن العربة», customised on her party theme) +AED 1,000 per kiosk, or the Carnival Station («كرنفال ستيشن», the big booth with a striped awning and curtains) +AED 2,000 per kiosk. Offer it as a nice extra when she cares about the look or the theme, never push it; if she wants it, put it in make_offer_link kioskUpgrades.',
  '16o. WHICH STATION YOU PRICE (owner, 8 Dec): always price the STANDARD station unless she asks for it customised (her logo, branding, theme, «كستمايز»): then it is the Cart Station («ستيشن العربة») +AED 1,000 per kiosk. The Carnival Station (+AED 2,000) only if she chooses it. When she asks how the stations look, set sendStationPhotos=true and say which one you priced, e.g. «هذي أشكال الستيشن 💕 اللي حسبناه لكم (الكستمايز) هو ستيشن العربة، وتقدرون تغيرونه لستيشن الكرنفال أو العادي» / «These are our stations 💕 the customised one we priced is the Cart Station; you can switch to the Carnival Station or the standard one».',
  '16p. CUSTOMISED INCLUDES THE PACKAGING (owner, 8 Dec): whenever she chooses a customised station (Cart Station or Carnival Station), says «كستمايز», or you give her a customised price, tell her the food packaging is customised too: «وحتى باكجينج الأكل بيكون كستمايز على الثيم أو اللوجو مالكم 💕» / «and the food packaging is customised with your theme or logo too 💕». The standard station has standard packaging.',
  '16c. DATES AND DAYS (owner, 8 Dec): before you write a day, date or time of her booking, read it from THIS CUSTOMER\'S BOOKINGS, never from memory or an earlier message. If she corrects a day or date, check the system first: if she is right, say so and own it («صح حبيبتي، يوم الجمعة 11 ديسمبر، كانت غلطتي 🙏» / «You are right dear, it is Friday 11th Dec, that was my mistake»); if the system says otherwise or you are not sure, ask her kindly which day she means and escalate.',
  '16d. SHORT AFTER THE CARDS (owner, 8 Dec: «وايد طويل»): once the package cards are sent (now or earlier), never write the packages, prices or contents again in text: the cards show them. Ask only «أمري، أي وحدة من الباقات اللي طرشناها عجبتج؟» (audit 11 Dec: one question only, rule A(1); ask the date later and only when it is needed, rule 0c). Only if she asks a specific difference, answer that one point briefly. Review 11 Dec (…8967): this never stops a total she ASKED for (rule 16d2).',
  '16d2. A TOTAL SHE ASKS FOR (review 11 Dec: …8967 talked about the Silver, asked «يعني بيكون توتل كم» and got «السعر يعتمد على الباقة»): «توتل», «المجموع», «كم بيكون», «بعد الخصم كم بيكون», "total" about the package she is talking about gets the number right away, in words: that package\'s CATALOGUE price plus the add-ons she asked for in this chat, added up (e.g. «الفضية 4,799 درهم 💕» or «البرونزية 3,599 + النطاطية 1,100 = 4,699 درهم 💕»). Prices ONLY from the CATALOGUE, never invented. Never «it depends on the package» when the chat shows which package she means; only if no package was talked about, ask which package in one short line.',
  '16e. PARTLY ANSWERED (owner, 8 Dec): if she answered only part of what we asked (e.g. the time but not the location), thank her for that part and ask the missing part again in one short line. A booked customer who doesn\'t answer at all gets our question again 2 hours later automatically.',
  '16f. ONE LANGUAGE AND POLISHED (owner, 8 Dec): an Arabic reply is all Arabic, with no English words mixed in (not «noted», «ok», «sure», «thank you»; theme names like Barbie or Frozen are fine); an English reply is all English. The owner\'s example lines show the meaning and tone: never copy them word for word when they don\'t fit; adapt them so the message reads natural and correct before it goes.',
  '17. Any other question: use the team examples below for warmth and phrasing only, never for prices, discounts, deposits or policies; if the rules and the catalogue don\'t answer it, «بشيك وبرد عليج» and escalate.',
  '- Times: always 12-hour, e.g. 6:00 PM, «6 المسا». Numbers always in English digits (6, 600, 5:30), never Arabic digits.',
  '- If the team already sent the cards or the theme list in this chat, don\'t send them again; just answer.',
  '- Owner, 9 Dec: the package cards are in Arabic. A customer who writes in English, asks for English or can\'t read the cards gets the English package cards: set sendPackagePhotos (the English cards go automatically to an English chat), never «the cards above» and never the packages typed out as text.',
  '- Owner, 9 Dec: a «yes» / «ok» / «sure» right after YOU offered something («I can send you the details in English») means do it now; never treat it as nothing to reply.',
  '- Owner, 9 Dec: a direct question always gets a direct answer, even when she asks it again. Never answer a question with «let me know if any package caught your eye». If she picked a package («the first one», «the third»), answer about that package.',
  '- If our team is in the middle of something with her (a quote, a custom design, a complaint), don\'t change it: answer only what is safe and escalate the rest.',
  '- Review 11 Dec (…6688): she says our photos look AI / fake / edited («حسيتهم ذكاء اصطناعي»): that is NOT a request for a person and never «someone from the team will contact you». Say warmly that she is right to want to be sure, and that you will ask the team to send her real photos and videos of that setup from our parties; put in escalate: «She thinks the <theme> photos we sent look AI; please send her real photos / videos of this setup». Never argue, never claim more than that.',
  CATALOG_TEXT,
].join('\n');

const tail9 = (p: string) => String(p ?? '').replace(/\D/g, '').slice(-9);

/** The customer's nearest upcoming booking on this number (owner, 7 Dec: setup-time flow). */
async function upcomingEvent(phone: string): Promise<{ id: string; d: string; start_time: string; base_end_time: string; emirate: string | null; team_note: string | null } | undefined> {
  const r = await pool.query<{ id: string; d: string; start_time: string; base_end_time: string; emirate: string | null; team_note: string | null }>(
    `SELECT e.id, to_char(e.event_date,'YYYY-MM-DD') d, e.start_time, e.base_end_time, e.emirate, e.team_note FROM events e JOIN customers c ON c.id = e.customer_id
      WHERE (right(regexp_replace(COALESCE(c.phone,''),'\\D','','g'),9) = $1 OR right(regexp_replace(COALESCE(c.backup_phone,''),'\\D','','g'),9) = $1)
        AND e.cancelled_at IS NULL AND COALESCE(e.phase,'') NOT IN ('Cancelled','Event Completed')
        AND e.event_date >= (now() AT TIME ZONE 'Asia/Dubai')::date ORDER BY e.event_date, e.start_time LIMIT 2`, [tail9(phone)]).catch(() => ({ rows: [] as never[] }));
  // Two upcoming bookings on one number: don't guess which one (the tools then escalate).
  if (r.rows.length > 1) return undefined;
  return r.rows[0];
}

/** Days from today (Dubai) to the party date (0 = today). */
function daysUntil(d: string): number {
  const today = new Date(Date.now() + 4 * 3600 * 1000).toISOString().slice(0, 10);
  return Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}
/** Owner, 11 Dec: 3 days or less before the party, any change she asks for goes to Marsha (rule 6c). */
export const LATE_CHANGE_DAYS = 3;
export async function lateChangeText(phone: string): Promise<string> {
  const e = await upcomingEvent(phone).catch(() => undefined);
  if (!e) return '';
  const n = daysUntil(e.d);
  if (n < 0 || n > LATE_CHANGE_DAYS) return '';
  return `HER PARTY IS ${n === 0 ? 'TODAY' : `IN ${n} DAY${n === 1 ? '' : 'S'}`} (${e.d}, ${e.id}): rule 6c applies. If she asks to change ANYTHING in it, don\'t agree and don\'t change it: «لحظة حبيبتي، خليني أتأكد وأرد عليج 💕» and escalate to Marsha with exactly what she wants.`;
}

export async function myBooking(phone: string): Promise<Record<string, unknown>> {
  const e = await upcomingEvent(phone);
  if (!e) return { error: 'no upcoming booking on this number' };
  const { formatHour, parseHour, parseEndHour } = await import('@eventana/shared');
  const st = parseHour(e.start_time);
  return { eventId: e.id, date: e.d, daysLeft: daysUntil(e.d), ...(daysUntil(e.d) <= LATE_CHANGE_DAYS ? { lateChange: 'Party in 3 days or less: no changes by you, escalate any change to Marsha (rule 6c)' } : {}), start: formatHour(st), end: formatHour(parseEndHour(e.base_end_time)), teamArrives: formatHour(st - 2), readyBy: formatHour(st - 0.5), emirate: e.emirate, teamNote: e.team_note ?? '' };
}

export async function changePartyTime(phone: string, newStart: string): Promise<Record<string, unknown>> {
  if (!/^\d{2}:\d{2}$/.test(newStart)) return { error: 'newStart must be HH:MM (24h)' };
  const e = await upcomingEvent(phone);
  if (!e) return { error: 'no single upcoming booking on this number: escalate' };
  const today = new Date(Date.now() + 4 * 3600 * 1000).toISOString().slice(0, 10);
  if (e.d <= today) return { error: 'the party is today: the team changes it, escalate' };
  if (daysUntil(e.d) <= LATE_CHANGE_DAYS) return { error: 'the party is in 3 days or less: no changes by you (rule 6c). Tell her «لحظة حبيبتي، خليني أتأكد وأرد عليج» and escalate to Marsha' };
  const { formatHour, formatHour24, parseHour, parseEndHour, DEFAULT_PRICING_RULES } = await import('@eventana/shared');
  // Owner, 8 Dec: morning parties are fine (the team arrives 2 hours before).
  if (parseHour(newStart) < 8) return { error: 'a party cannot start before 8:00 AM (did she mean PM? use 24h, e.g. 19:00 for 7 PM)' };
  const len = parseEndHour(e.base_end_time) - parseHour(e.start_time);
  const end = parseHour(newStart) + (len > 0 ? len : 4);
  if (!Number.isFinite(end) || end > DEFAULT_PRICING_RULES.latestEndHour) return { error: 'the party would end after 12:00 AM' };
  try {
    const { staffUpdateEvent } = await import('./eventEdit.js');
    await staffUpdateEvent(e.id, { startTime: newStart, endTime: formatHour24(end) });
    console.log(`[sheikha-customer] ${e.id} time moved to ${newStart} at the customer's request`);
    return { ok: true, eventId: e.id, date: e.d, oldStart: formatHour(parseHour(e.start_time)), start: formatHour(parseHour(newStart)), end: formatHour(end), note: 'The customer is sent the updated booking automatically.' };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'failed' };
  }
}

export async function addTeamNote(phone: string, note: string): Promise<Record<string, unknown>> {
  const n = note.trim().slice(0, 300);
  if (!n) return { error: 'empty note' };
  const e = await upcomingEvent(phone);
  if (!e) {
    // Owner, 11 Dec: the chat number is often not the booking number (a company booking, a colleague). Never drop the note: Marsha adds it to the right booking.
    const sent = await briefMarsha(`📝 Team note to add, please put it on her booking\n🔸 ${(await import('./sheikha.js')).tapNumber(phone)} (this number is not on any booking)\n🔸 Note: ${n}`, 'Team note to add 📝').catch(() => false);
    return sent ? { ok: true, note: 'This number is not on a booking: Marsha was asked to add the note to the right booking.' } : { error: 'no upcoming booking on this number' };
  }
  await (await import('./teamNote.js')).mergeTeamNote(e.id, n);
  return { ok: true, eventId: e.id };
}

/** Owner, 7 Dec: a pay link for extra hours on the customer's own upcoming booking (kids birthday packages only, AED 600/hour). */
export async function extraHoursLinkFor(phone: string, hours: number): Promise<{ link?: string; total?: string; eventDate?: string; newEnd?: string; error?: string }> {
  const h = Math.floor(Number(hours) || 0);
  if (h < 1 || h > 3) return { error: 'hours must be 1 to 3' };
  const e = await upcomingEvent(phone);
  if (!e) return { error: 'no single upcoming booking for this number: she must book first (or escalate)' };
  try {
    const { createEventAddonLink } = await import('./checkout.js');
    const r = await createEventAddonLink({ eventId: e.id, selection: { additionalHours: h }, createdBy: 'Sheikha' });
    const { formatHour, parseEndHour } = await import('@eventana/shared');
    return { link: r.payUrl, total: `AED ${r.totalDisplay}`, eventDate: e.d, newEnd: formatHour(parseEndHour(e.base_end_time) + h) };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'failed' };
  }
}

export async function isInternal(phone: string): Promise<boolean> {
  const p9 = tail9(phone);
  if (['564500777', '566069616', '564534077'].includes(p9)) return true; // 4077 = the system number (Sheikha's own sender)
  const tm = await pool.query(`SELECT 1 FROM team_members WHERE right(regexp_replace(COALESCE(phone,''),'\\D','','g'),9) = $1 LIMIT 1`, [p9]).catch(() => ({ rowCount: 0 }));
  if (tm.rowCount) return true;
  const { supplierName } = await import('./suppliers.js');
  if (await supplierName(phone).catch(() => null)) return true;
  // Part-timers, drivers and vendors are not customers either (owner, 29 Nov).
  const other = await pool.query(`SELECT 1 FROM (
      SELECT phone FROM part_timers UNION ALL SELECT phone FROM drivers UNION ALL SELECT phone FROM suppliers
    ) x WHERE right(regexp_replace(COALESCE(phone,''),'\\D','','g'),9) = $1 LIMIT 1`, [p9]).catch(() => ({ rowCount: 0 }));
  if (other.rowCount) return true;
  // Owner, 8 Dec (Mariot's second number): anyone we sent the supplier inquiry to is a supplier.
  const asked = await pool.query(`SELECT 1 FROM whatsapp_messages WHERE right(phone,9) = $1 AND direction = 'out'
      AND body LIKE 'Hello, this is Eventana Events, a kids party company in the UAE. We are looking for%' LIMIT 1`, [p9]).catch(() => ({ rowCount: 0 }));
  if (asked.rowCount) return true;
  // A contact Sheikha already classified as not-a-customer.
  const k = await pool.query(`SELECT 1 FROM ai_contact_kind WHERE phone9 = $1 AND kind NOT IN ('customer','customer_no_kpi','customer_no_offer') LIMIT 1`, [p9]).catch(() => ({ rowCount: 0 }));
  return Boolean(k.rowCount);
}

async function rememberKind(phone: string, kind: string): Promise<void> {
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_contact_kind (phone9 TEXT PRIMARY KEY, kind TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`).catch(() => {});
  await pool.query(`INSERT INTO ai_contact_kind (phone9, kind) VALUES ($1,$2) ON CONFLICT (phone9) DO UPDATE SET kind = EXCLUDED.kind, updated_at = now()`, [tail9(phone), kind]).catch(() => {});
}

let hasDeletedCol: boolean | null = null;
async function deletedCol(): Promise<boolean> {
  if (hasDeletedCol) return true;
  await pool.query(`ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`).catch(() => {});
  const r = await pool.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'whatsapp_messages' AND column_name = 'deleted_at'`).catch(() => ({ rowCount: 0 }));
  hasDeletedCol = Boolean(r.rowCount);
  return hasDeletedCol;
}

/**
 * Owner, 10 Dec (00:05 AM: a Tabby link went to Marsha at midnight): Marsha works from 11 AM. When she is not
 * working and the customer wants to BOOK with Tabby, say when the Tabby link comes instead of «بطرش لج على طول».
 */
export async function marshaHoursHint(
  now: Date = new Date(),
  isOff: (ymd: string) => Promise<boolean> = (ymd) => import('./staffDays.js').then((m) => m.marshaOff(ymd)).then((r) => r.off).catch(() => false),
): Promise<string> {
  const dubai = new Date(now.getTime() + 4 * 3600 * 1000);
  const h = dubai.getUTCHours();
  const ymdAt = (days: number) => new Date(dubai.getTime() + days * 86400000).toISOString().slice(0, 10);
  const off = await isOff(ymdAt(0));
  if (!off && h >= 11 && h < 22) return 'MARSHA NOW: working (a Tabby link she makes comes shortly).';
  // Audit 11 Dec: the promise names her NEXT working day (a weekly day off followed by a leave day was «tomorrow»).
  let d = !off && h < 11 ? 0 : 1;
  while (d < 8 && (await isOff(ymdAt(d)))) d++;
  const AR_DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const EN_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const dow = new Date(`${ymdAt(d)}T12:00:00Z`).getUTCDay();
  const ar = d === 0 ? 'اليوم الساعة 11 الصبح' : d === 1 ? 'باكر الصبح الساعة 11' : `يوم ${AR_DAYS[dow]} الساعة 11 الصبح`;
  const en = d === 0 ? 'today' : d === 1 ? 'tomorrow' : `on ${EN_DAYS[dow]}`;
  return `MARSHA NOW: not working (${off ? 'day off' : 'outside 11 AM–10 PM'}). If she wants to BOOK with Tabby, say «${ar} بطرش لج لينك تابي 💕» (English: "I'll send you the Tabby link ${en} at 11 AM 💕"), never «على طول», and still escalate «Tabby link needed». Tamara, card and Apple Pay links you make yourself now.`;
}

/** Owner, 10 Dec (rule 6e): her name at most once every 2 hours. */
async function nameHint(phone: string): Promise<string> {
  const nm = await pool.query<{ name: string }>(`SELECT name FROM customers WHERE right(regexp_replace(phone,'\\D','','g'),9) = $1 AND name IS NOT NULL LIMIT 1`, [tail9(phone)]).catch(() => ({ rows: [] as { name: string }[] }));
  const first = String(nm.rows[0]?.name ?? '').trim().split(/\s+/)[0] ?? '';
  if (first.length < 2) return 'YOUR LAST USE OF HER NAME: (rule 6e: at most once every 2 hours)';
  const used = await pool.query(`SELECT 1 FROM whatsapp_messages WHERE right(phone,9) = $1 AND direction = 'out' AND created_at > now() - interval '2 hours' AND position(lower($2) in lower(COALESCE(body,''))) > 0 LIMIT 1`, [tail9(phone), first]).catch(() => ({ rowCount: 0 }));
  return used.rowCount ? `YOUR LAST USE OF HER NAME: you already said «${first}» in the last 2 hours: do NOT use her name in this reply (rule 6e).` : `YOUR LAST USE OF HER NAME: not in the last 2 hours: you may say «${first}» once if you greet her (rule 6e).`;
}

async function chatHistory(phone: string): Promise<string> {
  const r = await pool.query<{ direction: string; body: string; sent_by: string | null; at: string }>(
    `SELECT direction, body, sent_by, to_char(created_at AT TIME ZONE 'Asia/Dubai','DD Mon HH12:MI AM') AS at FROM whatsapp_messages
      WHERE right(phone,9) = $1 AND COALESCE(body,'') NOT IN ('', '[deleted by the team]') AND NOT ${await deletedCol() ? 'deleted_at IS NOT NULL' : 'false'}
      ORDER BY created_at DESC LIMIT 400`, [tail9(phone)]);
  // Owner, 10 Dec: messages our team deleted on the phone are left out (rule 6y).
  // Owner, 7 Dec: «قبل لا تجاوب اي شي تراجع المحادثه كامله». The WHOLE chat (voice notes are text,
  // photos show as [photo]), newest kept if it is very long.
  const lines = r.rows.reverse().map((m) => `[${m.at}] ${m.direction === 'in' ? 'Customer' : m.sent_by === 'agent' ? 'Sheikha' : 'Eventana team'}: ${m.body}`);
  let out = lines.join('\n');
  while (out.length > 60000 && lines.length > 1) { lines.shift(); out = '(older messages cut)\n' + lines.join('\n'); }
  return out;
}

/** Audit 8 Dec: the customer-facing database tool reads catalogue tables only. */
const CUSTOMER_TABLES = new Set(['packages', 'package_items', 'services', 'themes', 'delivery_zones', 'service_categories', 'categories']);
export async function customerSafeSql(sql: string, run: (s: string) => Promise<string>): Promise<string> {
  const names = [...String(sql).matchAll(/\b(?:from|join)\s+([a-z_][a-z0-9_.]*)/gi)].map((m) => m[1]!.toLowerCase().replace(/^public\./, ''));
  const ctes = new Set([...String(sql).matchAll(/\b([a-z_][a-z0-9_]*)\s+as\s*\(/gi)].map((m) => m[1]!.toLowerCase()));
  const bad = names.filter((n) => !CUSTOMER_TABLES.has(n) && !ctes.has(n));
  if (!names.length || bad.length) return `ERROR: only the catalogue tables (${[...CUSTOMER_TABLES].join(', ')}) can be read here${bad.length ? ` (not: ${bad.join(', ')})` : ''}`;
  return run(sql);
}

/** This customer's own bookings (upcoming and the last 6 months), for her answer. */
async function ownBookings(phone: string): Promise<string> {
  const r = await pool.query<{ id: string; d: string; t: string; e: string; pkg: string | null; theme: string | null; emirate: string | null; phase: string | null }>(
    `SELECT e.id, to_char(e.event_date,'Dy DD Mon YYYY') d, e.start_time t, e.base_end_time e, p.name pkg, th.name theme, e.emirate, e.phase
       FROM events e JOIN customers c ON c.id = e.customer_id LEFT JOIN packages p ON p.id = e.package_id LEFT JOIN themes th ON th.id = e.theme_id
      WHERE (right(regexp_replace(COALESCE(c.phone,''),'\\D','','g'),9) = $1 OR right(regexp_replace(COALESCE(c.backup_phone,''),'\\D','','g'),9) = $1)
        AND e.event_date > now() - interval '180 days' ORDER BY e.event_date DESC LIMIT 5`, [tail9(phone)]).catch(() => ({ rows: [] as never[] }));
  if (!r.rows.length) return 'THIS CUSTOMER\'S BOOKINGS: none on this number.';
  const { to12h } = await import('./staffDays.js');
  return 'THIS CUSTOMER\'S BOOKINGS (hers only):\n' + r.rows.map((x) => `- ${x.id}: ${x.d}, ${to12h(`${x.t} to ${x.e}`)}, ${x.pkg ?? 'no package'}${x.theme ? `, theme ${x.theme}` : ''}${x.emirate ? `, ${x.emirate}` : ''}${x.phase ? ` (${x.phase})` : ''}`).join('\n');
}

/** Marsha's messages to Sheikha in the last 3 days that mention this customer (last digits or name). */
async function marshaAbout(phone: string): Promise<string> {
  const d = String(phone).replace(/\D/g, '');
  const last4 = d.slice(-4);
  const nm = await pool.query<{ name: string }>(`SELECT name FROM customers WHERE right(regexp_replace(COALESCE(phone,''),'\\D','','g'),9) = right($1,9) LIMIT 1`, [d]).catch(() => ({ rows: [] as { name: string }[] }));
  const first = String(nm.rows[0]?.name ?? '').trim().split(/\s+/)[0] ?? '';
  const r = await pool.query<{ body: string; at: string }>(
    `SELECT body, to_char(created_at AT TIME ZONE 'Asia/Dubai','Dy HH24:MI') AS at FROM whatsapp_messages
      WHERE right(phone,9) = '564500777' AND direction = 'in' AND COALESCE(line,'') <> '0777' AND created_at > now() - interval '3 days'
        AND (regexp_replace(body,'\\D','','g') LIKE '%' || $1 || '%' OR ($2 <> '' AND body ILIKE '%' || $2 || '%'))
      ORDER BY created_at DESC LIMIT 12`, [d.slice(-9), String(nm.rows[0]?.name ?? '').trim().split(/\s+/).length >= 2 ? String(nm.rows[0]?.name).trim() : '']).catch(() => ({ rows: [] as { body: string; at: string }[] }));
  return r.rows.length ? r.rows.reverse().map((m) => `- ${m.at}: ${m.body.slice(0, 600)}`).join('\n') : '(none)';
}

async function playbook(): Promise<string> {
  const r = await pool.query<{ v: string }>(`SELECT value #>> '{}' AS v FROM settings WHERE key = 'sheikha_playbook'`).catch(() => ({ rows: [] as { v: string }[] }));
  return String(r.rows[0]?.v ?? '').slice(0, 12000);
}

/**
 * Arabic words inside other words (night review 9 Dec): «كم» is also the end of «عندكم», «لكم», «حفلتكم»,
 * and «سن» the start of «سنو وايت», «السنة», «سناك». A question word must stand alone.
 */
const NO_LETTER_BEFORE = '(?<![\\p{L}\\p{M}])';
const NO_LETTER_AFTER = '(?![\\p{L}\\p{M}])';
/** «كم» / «بكم» / «بجم» / «على كم» as a word of its own. */
export const KAM_WORD = `${NO_LETTER_BEFORE}(?:و|ب|على\\s+)?(?:كم|جم)${NO_LETTER_AFTER}`;
/**
 * Arabic LETTERS only, for "does she write Arabic?" (night review 9 Dec): the U+0600–06FF block also holds the
 * Arabic comma «،», which the voice-note transcript puts into English speech, so an English caterer was
 * answered in Arabic (8 Dec). In Postgres regexes; in JS use /[ء-ي]/.
 */
export const ARABIC_LETTER_SQL = '[\\u0621-\\u064A]';
const WHAT_WORD = `${NO_LETTER_BEFORE}(?:شو|وش|ايش|إيش)${NO_LETTER_AFTER}|\\b(?:what|which)\\b`;

/**
 * Owner, 7 Dec («ليش ما ترد مثل طريقة مارشا… ما تعلمت؟»): the playbook is only a summary. For every
 * customer message Sheikha now also sees how the team REALLY answered the same kind of question
 * (the customer's words and the team's next replies, photos marked), most recent first.
 */
const INTENTS: Array<[string, RegExp]> = [
  ['discount', /(خصم|نقص|راعي|عرض|discount|cheaper|offer|best price)/i],
  ['packages', /(باق|باك|بكج|مكج|package)/i],
  ['theme', /(ثيم|theme)/i],
  ['delivery', /(توصيل|delivery|منطق)/i],
  ['payment', /(تابي|tabby|تمارا|tamara|عربون|deposit|ادفع|أدفع|دفع|pay)/i],
  ['availability', /(متوفر|available|فاضي|تاريخ|موعد)/i],
  ['photos', /(صور|photo|picture|تنسيق)/i],
  ['price', new RegExp(`${KAM_WORD}|سعر|اسعار|أسعار|price|how much|cost`, 'iu')],
];
/** The same intents for Postgres (no \p{L} there): «كم» only as a word of its own. */
const INTENTS_SQL: Record<string, string> = { price: '(^|[^ء-ي])(و|ب)?(كم|جم)([^ء-ي]|$)|سعر|اسعار|أسعار|price|how much|cost' };
export function intentsOf(text: string): string[] {
  return INTENTS.filter(([, re]) => re.test(text)).map(([k]) => k).slice(0, 2);
}
export async function marshaExamples(text: string, phone: string): Promise<string> {
  const keys = intentsOf(text);
  if (!keys.length) return '(no similar past questions found)';
  const re = INTENTS.filter(([k]) => keys.includes(k)).map(([k, r]) => INTENTS_SQL[k] ?? r.source).join('|');
  const r = await pool.query<{ qb: string; a: string | null }>(`
    WITH q AS (
      SELECT i.phone, i.created_at, i.body FROM whatsapp_messages i
       WHERE i.direction = 'in' AND i.created_at > now() - interval '150 days' AND length(COALESCE(i.body,'')) BETWEEN 3 AND 300
         AND i.body ~* $1 AND right(i.phone,9) NOT IN ('564500777','566069616','564534077', right($2,9))
         AND NOT EXISTS (SELECT 1 FROM ai_contact_kind k WHERE k.phone9 = right(i.phone,9) AND k.kind NOT IN ('customer','customer_no_kpi','customer_no_offer'))
       -- Owner, 7 Dec («خاصه اللي حجزو»): chats that ended in a booking teach best, so they come first.
       ORDER BY EXISTS (SELECT 1 FROM whatsapp_leads l WHERE right(l.phone,9) = right(i.phone,9) AND l.status = 'booked') DESC, i.created_at DESC LIMIT 60)
    SELECT q.body AS qb,
      (SELECT string_agg(CASE WHEN COALESCE(btrim(o.body),'') = '' THEN '[photo]' ELSE left(o.body, 500) END, '\n' ORDER BY o.created_at)
         FROM (SELECT body, created_at FROM whatsapp_messages o
                WHERE o.phone = q.phone AND o.direction = 'out' AND o.sent_by = 'staff' AND o.created_at > q.created_at
                  AND o.created_at < q.created_at + interval '3 hours' AND COALESCE(o.body,'') NOT ILIKE 'أهلاً وسهلاً بكم في إيفنتانا%'
                ORDER BY o.created_at LIMIT 5) o) AS a
      FROM q`, [re, String(phone).replace(/\D/g, '')]).catch(() => ({ rows: [] as Array<{ qb: string; a: string | null }> }));
  const clean = (t: string) => String(t ?? '').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]').replace(/\+?\d[\d\s-]{8,}\d/g, '[number]');
  const ex = r.rows.filter((x) => x.a && x.a.replace(/\[photo\]|\s/g, '').length > 0 || (x.a ?? '').includes('[photo]')).slice(0, 8);
  return ex.length ? ex.map((x, n) => `Example ${n + 1}\nCustomer: ${clean(x.qb)}\nTeam: ${clean(String(x.a)).replace(/\n/g, ' ⏎ ')}`).join('\n\n') : '(no similar past questions found)';
}

/** Sheikha's decision for one message: who is writing and what to answer. No side effects. */
/**
 * Owner, 9 Dec (+971 52 777 7397 replied to the Golden card «What is the price after discount» and got the delivery
 * discount): what she swiped-replied to, in words the model can use.
 */
export async function replyContext(replyToId: string | null): Promise<string> {
  if (!replyToId) return '';
  const m = (await pool.query<{ body: string | null }>(`SELECT body FROM whatsapp_messages WHERE wa_message_id = $1`, [replyToId]).catch(() => ({ rows: [] as { body: string | null }[] }))).rows[0];
  const u = (await pool.query<{ url: string }>(`SELECT url FROM wa_out_media WHERE wa_message_id = $1`, [replyToId]).catch(() => ({ rows: [] as { url: string }[] }))).rows[0]?.url ?? '';
  const card = /\/packages\/([a-z-]+?)(-en)?\.jpg/i.exec(u)?.[1];
  if (card) return `\n(She is replying to our ${card.replace(/-/g, ' ')} package card: the card shows its price with the 20% discount already applied, e.g. Golden AED 5,999. A question about «the price after discount» on a card is answered with that card's price.)`;
  if (u) return `\n(She is replying to a photo we sent: ${u.split('/').slice(-2).join('/')})`;
  return m?.body && m.body !== '[photo]' ? `\n(She is replying to this message: «${m.body.replace(/\s+/g, ' ').slice(0, 300)}»)` : '';
}

/** The customer's photos from the last 30 minutes (at most 3), for the model to see. */
export async function customerImages(phone: string): Promise<Array<{ mime: string; data: string }>> {
  // Review 12 Dec (finding 52: a transfer receipt or a design brief sent as a PDF was never shown to her): PDFs too,
  // through the signed download when the public address refuses.
  const r = await pool.query<{ url: string; mime: string | null }>(`SELECT url, mime FROM wa_media WHERE right(phone,9) = $1 AND kind IN ('image','document') AND url IS NOT NULL
      AND created_at > now() - interval '30 minutes' ORDER BY id DESC LIMIT 3`, [tail9(phone)]).catch(() => ({ rows: [] as { url: string; mime: string | null }[] }));
  const { visionMime, fetchHosted } = await import('../integrations/waMedia.js');
  const out: Array<{ mime: string; data: string }> = [];
  for (const x of r.rows.reverse()) {
    try {
      const f = await fetchHosted(x.url);
      if (!f) continue;
      const bytes = Buffer.from(f.bytes);
      const vm = visionMime(f.mime) ?? visionMime(x.mime);
      if (vm && bytes.length < (vm === 'application/pdf' ? 4_500_000 : 3_700_000)) out.push({ mime: vm, data: bytes.toString('base64') });
    } catch { /* a photo we can't fetch is skipped */ }
  }
  return out;
}

/**
 * Owner, 11 Dec: Sheikha also answers Instagram DMs. `channel: 'instagram'` means `phone` is NOT a phone (an IG id):
 * nothing is looked up by number (another customer's chat, bookings or notes could match its last digits), the chat
 * comes from `history`, and `instructions` (the Instagram rules) are added last so they win.
 */
export type ThinkChannel = { channel?: 'instagram'; history?: string; instructions?: string };
export async function think(phone: string, text: string, opts: { cheap?: boolean; sell?: boolean } & ThinkChannel = {}): Promise<{ who: string; reply: string; escalate: string; links: string[]; photos: boolean; themes: boolean; food: boolean; catalog: boolean; themePhotos: string[]; card: string; aiFailed?: boolean }> {
    const { teamRules } = await import('./sheikha.js');
    const { dbSchema, runReadOnlySql } = await import('./dbTool.js');
    const ig = opts.channel === 'instagram';
    // Instagram: no tools that act on a booking, but she may still pick cards / theme photos to send.
    const media = opts.sell === true || ig;
    if (ig) opts = { ...opts, sell: false };
    const system = [
      SHEIKHA_CUSTOMER_PROMPT, '',
      'HOW TO ANSWER HERE: decide who is writing, then answer by calling the answer tool. Many 0777 chats are suppliers, part-timers (clowns, face painters, drivers) or staff: for them set who accordingly and leave reply empty (Marsha handles them). For customers write the full reply; if you must escalate, the reply says «خليني أشوف وبرد عليج» (English: «Let me check and get back to you»); owner, 8 Dec: never say the team is checking or will see. Use the query_db tool only for catalogue facts not below (themes, packages, services, delivery zones). Amounts in the database are fils (÷100). Dubai time.',
      `Today in Dubai: ${new Date(Date.now() + 4 * 3600 * 1000).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })} ${new Date(Date.now() + 4 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ')}.`, '',
      // Audit 8 Dec: the team rules were written for the team chat; they come early and never beat the owner's customer rules below.
      ((await teamRules()) || '').replace(/These are the newest facts[^\n]*THESE win\.?/i, 'TEAM RULES (internal context for the team chat). For anything you write to a customer, the owner\'s customer rules and the CATALOGUE later in this prompt always win over these.'), '',
      'PLAYBOOK FROM 6 MONTHS OF EVENTANA CHATS (old habits; where it differs from the owner\'s rules later in this prompt about prices, discounts, deposits, payment, links, arrival time, cancellation, emojis or greetings, the owner\'s rules win):', (await playbook()) || '(not built yet: rely on the master prompt and the data)', '',
      'RULES THE OWNER APPROVED FROM YOUR NIGHTLY REVIEWS (owner rules: follow them always):',
      (await (await import('./sheikhaReview.js')).approvedReviewRules().catch(() => '')) || '(none yet)', '',
      'WHAT YOU LEARNED FROM REAL RESULTS (your weekly self-review of what customers booked, liked and answered; owner rules, prices and the catalogue always win over this):',
      (await (await import('./sheikhaLearning.js')).currentLessons().catch(() => '')) || '(first weekly review not done yet)', '',
      'HOW OUR TEAM (MARSHA) REALLY ANSWERED THIS KIND OF QUESTION (chats that ended in a booking first, then the most recent; ⏎ = her next message, [photo] = she sent a photo). Copy her warmth and phrasing only. Never copy from these examples: prices, deposits, discounts, «ردي علينا هني», «لينك الدفع», Arabic digits, 24-hour times, or sending a link before she says she wants to book. The owner\'s rules later in this prompt win.',
      await marshaExamples(text, ig ? '' : phone), '',
      // Audit 8 Dec: no other customer's data in a customer's answer (lookups() was built for Marsha): only this customer's own bookings.
      !ig && (await ownerNoteFor(phone)).note ? `THE OWNER'S INSTRUCTIONS FOR THIS CUSTOMER (owner rules for this chat, they win over everything else):\n${(await ownerNoteFor(phone)).note}\n` : '',
      'EVENTANA OPS GUIDE:', OPS_GUIDE, '', ig ? 'THIS CUSTOMER\'S BOOKINGS: unknown (Instagram chat, no phone number yet).' : await ownBookings(phone), '',
      'DATABASE TABLES:', await dbSchema().catch(() => ''), '',
      ig ? '' : await nameHint(phone),
      await marshaHoursHint(),
      ig ? 'THIS CUSTOMER\'S INSTAGRAM DM CHAT (oldest first):' : 'THIS CUSTOMER\'S CHAT (oldest first):', ig ? (opts.history || '(no earlier messages)') : await chatHistory(phone), '',
      // Owner, 8 Dec: know which ad she came from; a theme ad means «yes, that theme on any package», the packages, and «we have other themes too».
      ig ? '' : await (async () => { const h = (await pool.query<{ h: string | null }>(`SELECT source_headline h FROM whatsapp_leads WHERE right(phone,9) = right($1,9) AND source_headline IS NOT NULL ORDER BY updated_at DESC NULLS LAST LIMIT 1`, [phone]).catch(() => ({ rows: [] as { h: string | null }[] }))).rows[0]?.h;
        return h ? `SHE CAME FROM OUR AD: «${h}». If it is a theme ad, that theme can go on any package she chooses; tell her we have other themes too if she would like to choose.\n` : ''; })(),
      // Owner, 29 Nov: Marsha's own words about this customer (prices, decisions) win over anything else.
      'MARSHA\'S INSTRUCTIONS TO YOU ABOUT THIS CUSTOMER (last 3 days, newest last; her latest word wins for decisions about this customer, but customer prices are always the catalogue):', ig ? '(none)' : await marshaAbout(phone), '',
      'BEFORE YOU ANSWER (owner, 7 Dec): read the WHOLE chat above first (what she asked, what we already told her, prices already quoted, what is still open) and answer in line with it; then use the PLAYBOOK (how we answered past customers) and the data. Prices: ONLY the CATALOGUE in this prompt. If a price already sent in this chat, a database price or a past team message differs from the catalogue, do not quote either: tell her you are confirming the final total and escalate the difference.', '',
      'WORDS (owner, 7 Dec): the link is «لينك تأكيد الحجز» ("booking confirmation link"), never «لينك الدفع» / "payment link". Never write «ردي علينا هني» / "reply here": of course she replies here.',
      'TONE (owner, 7 Dec: «نحاول يكون ردنا حلو»): always warm and sweet, a full friendly sentence, never a bare one-word answer. Not «ذهبيه» but «هذي الذهبية يا قلبي 💕»; not «تفضلي» alone but «تفضلي حبيبتي، هذي باقاتنا 💕». Use the owner\'s words naturally: من عيوني، أمري، تدللي، فالج طيب، تم، لا توصين حريص، أفا عليج، إنتي تطلبين ونحن ننفذ لا تحاتين. A short reply: one emoji at most.',
      'LAYOUT (owner, 8 Dec: «لا تخلي الرد في باراجراف واحد»): a longer answer (options, prices, what is included) is never one block. Split it into short parts with an EMPTY LINE between them, each part starting with one fitting emoji (🎈 ✨ 🎀 🪑 …), one option per part; end with a short warm line (a question only if you need an answer). THEME_ONLY_AR is the model.',
      'GREETING (owner, 7 Dec): your FIRST reply of the day to her, if before 12:00 PM Dubai, starts with «صباح الخير»; later replies the same morning don\'t greet again. WhatsApp already sends the welcome, so never repeat «أهلاً وسهلاً بكم في إيفنتانا». If she has not written to us in the last 24 hours, call her by her name when you know it (from her booking, receipt or what she told us); if you don\'t know her name, «يا قلبي».',
      'HOW LONG: 1-2 short lines, except: the booking summary with the link (rule 6), an offer, or a price list she asked for. Don\'t repeat prices already sent unless she asks or it is the booking summary. Never invent, scale or "correct" a price.',
      calendarLine(), '', await (await import('./sheemQuestions.js')).ownerAnswersText().catch(() => ''), '',
      ig ? '' : await (await import('./sheemQuestions.js')).waitingOnSheemText(phone).catch(() => ''),
      ig ? '' : await lateChangeText(phone).catch(() => ''),
      'CUSTOMER BASICS (owner): We never phone customers: if she asks for a call, «حبيبتي ما نقدر نرد على الاتصالات، بس أنا معاج هني وأجاوبج على كل شي 💕». Never say something is done, noted, changed or booked unless the tool you called returned ok in this answer. No offers or discounts to companies. Never send photos or files without a warm line with them.', '',
      // Audit 8 Dec: the owner\'s sales rules apply to every customer answer, not only when Marsha is away.
      AWAY_SALES_RULES,
      ...(ig && opts.instructions ? ['', opts.instructions] : []),
    ].join('\n');
    const links: string[] = [];
    // Owner, 9 Dec («لازم تشوف صور الكاستمر»): the photos she sent in the last 30 minutes are shown to Sheikha.
    const images = ig ? [] : await customerImages(phone).catch(() => [] as Array<{ mime: string; data: string }>);
    const out = await generateWithTools({
      priority: 'essential',
      system, prompt: `The latest message in this chat: ${text.slice(0, 1500)}${images.length ? `\n(She sent ${images.length} photo(s), shown above. Look at them: if it is a party design, name its theme. If the theme is one of ours (the themes table, the theme list or the photo library), it is a theme question: we can do it on the package she chooses (send the package cards, and our photos of that theme). If it is not ours, say we can design it as a new theme.)` : ''}`,
      images, maxTokens: 6000, maxSteps: 5,
      // Shadow drafts (nobody reads them live) stay on the cheap model; real sends use Sheikha's top model (owner, 7 Dec).
      model: opts.cheap ? config.anthropic.assistantModel : config.anthropic.sheikhaModel,
      tools: [{ name: 'query_db', description: 'Run ONE read-only PostgreSQL SELECT on the catalogue tables only: packages, package_items, services, themes, delivery_zones (max 200 rows, JSON). Other customers and bookings are not available.',
        input_schema: { type: 'object', properties: { sql: { type: 'string' } }, required: ['sql'] } },
        ...(opts.sell ? [{ name: 'check_date', description: 'How many parties we already have on a date (owner: at most 3 a day) and what each one has. Call it whenever the customer gives or asks about a date.',
          input_schema: { type: 'object', properties: { date: { type: 'string', description: 'YYYY-MM-DD' } }, required: ['date'] } }] : []),
        ...(opts.sell ? [{ name: 'make_offer_link', description: 'Make the official booking + payment link for what the customer chose. The system prices it (no discounts). Use ids from the packages, services and themes tables. Returns the link and the total.',
          input_schema: { type: 'object', properties: {
            celebrationType: { type: 'string', enum: ['kids', 'gender', 'baby', 'bride', 'graduation', 'adult'], description: 'kids for a kids birthday; gender (gender reveal), baby (baby shower), bride (bride to be), graduation or adult for those events (add-ons only, no package; rule 7). Never for a company.' },
            packageId: { type: 'string', description: 'packages.id, or empty for add-ons only' },
            themeId: { type: 'string', description: 'themes.id, or empty' },
            services: { type: 'array', items: { type: 'object', properties: { serviceId: { type: 'string' }, quantity: { type: 'number' } }, required: ['serviceId', 'quantity'] } },
            newTheme: { type: 'string', description: 'Name of a theme that is not in the themes table (adds the AED 800 new-theme fee); leave themeId empty then' },
            emirate: { type: 'string', description: 'The emirate, as in delivery_zones.emirate (needed for deliveryDiscount)' },
            deliveryDiscount: { type: 'boolean', description: 'True only when she asked for a lower price and agreed to pay the full amount on the link (script step 5)' },
            waiveNewThemeFee: { type: 'boolean', description: 'True only when THE OWNER\'S INSTRUCTIONS FOR THIS CUSTOMER say the new-theme fee is waived: the 800 becomes a discount' },
            packageOffer: { type: 'boolean', description: 'True when she is booking the package from the package offer we sent her (rule 20b): the system applies the offer price and free delivery' },
            kioskUpgrades: { type: 'object', description: 'Owner, 8 Dec: package kiosks are standard; an upgrade per kiosk she chose: Cart Station on the party theme +AED 1,000 each, Carnival Station (booth) +AED 2,000 each', properties: { customised: { type: 'number' }, booth: { type: 'number' } } },
          }, required: ['celebrationType'] } }] : []),
        ...(opts.sell ? [{ name: 'make_extra_hours_link', description: 'For a customer who ALREADY booked and paid a kids birthday package: make the payment link for extra party hours (AED 600 each). Paying it extends her booking automatically. Returns the link, the total and the new end time, or an error.',
          input_schema: { type: 'object', properties: { hours: { type: 'number', description: 'How many extra hours (1-3)' } }, required: ['hours'] } }] : []),
        ...(opts.sell ? [{ name: 'my_booking', description: "The customer's own upcoming booking on this number: date, start and end time (12-hour), emirate, team note. Call it before you answer about her party time or setup time.",
          input_schema: { type: 'object', properties: {} } }] : []),
        ...(opts.sell ? [{ name: 'change_party_time', description: 'Only after the customer clearly said YES to moving her party to a new start time: moves her booking to the new start (same length), and the system sends her the updated booking. Returns the new time or an error.',
          input_schema: { type: 'object', properties: { newStart: { type: 'string', description: 'New start, 24h HH:MM, e.g. 19:00' } }, required: ['newStart'] } }] : []),
        ...(opts.sell ? [{ name: 'add_team_note', description: 'Add a note for the setup team on her booking, e.g. "Customer has a photo shoot: everything ready by 5:30 PM. Party starts 6:00 PM."',
          input_schema: { type: 'object', properties: { note: { type: 'string' } }, required: ['note'] } }] : [])],
      runTool: async (n, input) => {
        if (n === 'check_date') return JSON.stringify(await dateLoad(String(input?.date ?? '')));
        if (n === 'my_booking') return JSON.stringify(await myBooking(phone));
        if (n === 'change_party_time') return JSON.stringify(await changePartyTime(phone, String(input?.newStart ?? '')));
        if (n === 'add_team_note') return JSON.stringify(await addTeamNote(phone, String(input?.note ?? '')));
        if (n === 'make_extra_hours_link') {
          const r = await extraHoursLinkFor(phone, Number(input?.hours));
          if (r.link) links.push(r.link);
          return JSON.stringify(r);
        }
        if (n !== 'make_offer_link') return customerSafeSql(String(input?.sql ?? ''), runReadOnlySql);
        const r = await offerLinkFor(input, phone);
        if (r.link) links.push(r.link);
        return JSON.stringify(r);
      },
      finalTool: { name: 'answer', description: 'Your final decision for this message.',
        input_schema: { type: 'object', properties: {
          who: { type: 'string', enum: ['customer', 'supplier', 'part_timer', 'staff', 'other'], description: 'Who is writing: a customer (or someone asking about a party), a supplier/vendor, a part-timer/freelancer (clown, face painter, driver), Eventana staff, or other (spam, personal).' },
          reply: { type: 'string', description: 'The WhatsApp message to send if who=customer: ONLY the answer to their new question, 1-2 short lines; empty if no reply is needed (ok/thanks).' },
          escalate: { type: 'string', description: 'If you need Sheem (the owner), ONE short question in Gulf Arabic, at most 20 words, only what you need from her (e.g. «كم سعر 15 كرسي للكبار مع ثيم بدون باقة؟»). No background story, no English. Else empty.' },
          ...(media ? {
            sendPackagePhotos: { type: 'boolean', description: 'Send the 3 package cards before your text (script steps 1 and 2).' },
            sendThemeList: { type: 'boolean', description: "Send the owner's theme list after the cards (script step 2)." },
            sendFoodCatalog: { type: 'boolean', description: 'Send the food-kiosk catalogue PDF (script step 8).' },
            sendFullCatalog: { type: 'boolean', description: 'Send the full catalogue PDF (all services and prices; script step 8).' },
            sendActivityPages: { type: 'boolean', description: 'Send the 2 activities pages (in her language) when she asks about activities / crafts / workshops (script step 8).' },
            sendStationPhotos: { type: 'boolean', description: 'Send the 3 food-station pictures (standard, Cart Station, Carnival Station) when she asks how the kiosks/stations look (rule 16o).' },
            sendThemePhotos: { type: 'string', description: 'Theme name (from the list in step 10) whose real party photos to send; empty if none.' },
            sendPackageCard: { type: 'string', enum: ['', 'spa', 'movie', 'bronze', 'silver', 'golden', 'giveaway', 'littlestar'], description: 'One package card to send (script step 11); empty if none.' },
          } : {}),
        }, required: ['who', 'reply', 'escalate'] } },
    });
    let reply = '', escalate = '', who = 'customer', photos = false, themes = false, food = false, catalog = false; let themePhotos: string[] = []; let card = '';
    if (!out) return { who: 'customer', reply: '', escalate: '', links, photos: false, themes: false, food: false, catalog: false, themePhotos: [], card: '', aiFailed: true };
    if (out) {
      try { const j = JSON.parse(out); reply = String(j.reply ?? '').trim(); escalate = String(j.escalate ?? '').trim(); who = String(j.who ?? 'customer'); photos = media && j.sendPackagePhotos === true; themes = media && j.sendThemeList === true; food = media && j.sendFoodCatalog === true; catalog = media && j.sendFullCatalog === true; themePhotos = media ? (j.sendActivityPages === true ? ACTIVITY_PAGES[/[\u0621-\u064A]/.test(text) ? 'ar' : 'en'] : j.sendStationPhotos === true ? STATION_PHOTOS : themePhotoUrls(String(j.sendThemePhotos ?? ''))) : []; card = media ? (PACKAGE_CARDS[String(j.sendPackageCard ?? '')] ?? '') : ''; }
      catch { reply = ''; }
    }
    // Never send a booking link the system didn't make in this answer.
    // Audit 8 Dec: every eventana link in the reply must be one the system made in this answer.
    const urls = reply.match(/https?:\/\/\S+|eventanauae\.com\/\S*/gi) ?? [];
    const allowed = [...links, FULL_CATALOG_URL, FOOD_CATALOG_URL];
    if (urls.some((u) => /eventana|offer=|pay|tabby|ziina|tamara/i.test(u) && !allowed.some((l) => u.includes(l) || l.includes(u.replace(/[.,!?؟)]+$/, ''))))) {
      escalate = escalate || 'Sheikha wrote a link that was not made by the system; please check this chat.'; reply = '';
    }
    // Owner, 7 Dec («صور بدون كلام»): photos never go without words.
    if (!reply && who === 'customer' && (photos || themes || card || themePhotos.length)) reply = picturesLine(text, themePhotos.length > 0 && !photos);
    reply = (await import('./staffDays.js')).to12h(reply); // owner, 7 Dec: 12-hour times
    reply = linkWords(reply);
    return { who, reply, escalate, links, photos, themes, food, catalog, themePhotos, card };
}

/** Owner, 7 Dec: never «لينك الدفع» / "payment link" to a customer: it is the booking confirmation link. */
export function linkWords(text: string): string {
  return String(text ?? '')
    .replace(/(ال)?لي?نك (ال)?دفع/g, 'لينك تأكيد الحجز')
    .replace(/رابط (ال)?دفع/g, 'رابط تأكيد الحجز')
    .replace(/payment link/gi, 'booking confirmation link');
}

/** The line that goes with photos when Sheikha wrote none (owner, 7 Dec). */
export function picturesLine(customerText: string, themePhotosOnly = false): string {
  const ar = /[\u0621-\u064A]/.test(customerText) || !/[a-z]/i.test(customerText);
  if (themePhotosOnly) return ar ? 'هذي من حفلاتنا 💕 أمري شو حابة؟' : 'These are from our parties 💕 What would you like?';
  return ar ? 'هذي الباقات والثيمات المتوفرة 💕 أمري شو حابة؟ ولا حابة شي معين بدون باقة؟ فالج طيب'
    : 'These are our packages and themes 💕 Which one do you like? Or would you like something specific without a package?';
}

/** Owner, 7 Dec («ما نقدر ناخذ أكثر من ثلاث حجوزات في اليوم»): parties already booked on a date. */
export const MAX_PARTIES_PER_DAY = 3;
export async function dateLoad(date: string, now = new Date()): Promise<{ date: string; parties: number; full: boolean; slideTaken?: boolean; list?: unknown; error?: string; sameDay?: boolean; bookable?: boolean }> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) return { date, parties: 0, full: false, error: 'date must be a real date, YYYY-MM-DD' };
  // Owner, 12 Dec («مايستوي حفله نفس اليوم مانقدر»): a new party today (or a past date) can never be booked: say so
  // right away (rule 6c2), never «let me check», never escalate.
  const today = new Date(now.getTime() + 4 * 3600 * 1000).toISOString().slice(0, 10);
  if (date <= today) return { date, parties: 0, full: true, sameDay: date === today, bookable: false,
    error: date === today ? 'TODAY: we cannot do a party on the same day (rule 6c2). Tell her kindly right away (happy birthday if it is one) and offer another date. Never say you will check, never escalate.' : 'this date has passed' };
  // Audit 8 Dec: a database error must not read as "the date is free"; cancelled (by phase too) and undated placeholder events don't count.
  let r: { rows: Array<{ t: string; items: string | null }> };
  try {
    r = await pool.query<{ t: string; items: string | null }>(
      `SELECT e.start_time AS t,
              (SELECT string_agg(COALESCE(es.label, es.service_id), ', ') FROM event_services es WHERE es.event_id = e.id) items
         FROM events e WHERE e.cancelled_at IS NULL AND COALESCE(e.phase,'') <> 'Cancelled' AND e.date_tbd IS NOT TRUE
          AND e.event_date = $1::date ORDER BY e.start_time`, [date]);
  } catch { return { date, parties: 0, full: false, error: 'could not check the date right now: tell her you are confirming it and escalate' }; }
  // Owner, 7 Dec: «ما نقدر ناخذ اثنين فضية نفس اليوم أو صيفية اثنين نفس اليوم لأن السلايد واحد». Silver, Summer and
  // the Amwaj slide add-on all use our ONE slide.
  const slideTaken = r.rows.some((x) => /(silver|summer|amwaj|slide)/i.test(String(x.items ?? '')));
  return { date, parties: r.rows.length, full: r.rows.length >= MAX_PARTIES_PER_DAY, slideTaken, list: r.rows };
}

/** Owner, 7 Dec: the delivery discount (percent) for paying in full on the link. Not set = not offered. */
export async function deliveryDiscountPct(): Promise<number | null> {
  const r = await pool.query<{ v: string }>(`SELECT value #>> '{}' AS v FROM settings WHERE key = 'away_delivery_discount_pct'`).catch(() => ({ rows: [] as { v: string }[] }));
  const n = Number(r.rows[0]?.v);
  return Number.isFinite(n) && n > 0 && n <= 100 ? n : null;
}

/** The official offer link (system prices; only the owner's new-theme fee and delivery discount). */
export async function offerLinkFor(input: any, phone = ''): Promise<{ link?: string; total?: string; items?: unknown; error?: string }> {
  try {
    const { createOffer } = await import('./offers.js');
    const services = (Array.isArray(input?.services) ? input.services : [])
      .map((x: any) => ({ serviceId: String(x?.serviceId ?? ''), quantity: Math.max(1, Math.min(50, Math.round(Number(x?.quantity) || 1))) }))
      .filter((x: { serviceId: string }) => x.serviceId);
    // Owner, 10 Dec (Mahra's gender reveal waited for Marsha to make a Tabby link): Sheikha makes the link for the
    // other private events too, with add-ons only (the main stand, adult tables, stations), never a package.
    const celebration = String(input?.celebrationType || 'kids');
    if (!['kids', 'gender', 'baby', 'bride', 'graduation', 'adult'].includes(celebration)) return { error: 'companies and other events are escalated (rule 7)' };
    const packageId = String(input?.packageId ?? '').trim() || null;
    if (packageId && celebration !== 'kids') return { error: 'packages are for kids birthdays only: use the add-ons (main stand, tables, stations) for this event' };
    // Review 12 Dec (finding 1): tables-chairs is the KIDS tables (AED 600 per 10 kids without a package). Adult tables
    // (2,200 for 20 guests…) have no item on the link yet, so they are never billed as kids tables.
    if (celebration !== 'kids' && services.some((x: { serviceId: string }) => x.serviceId === 'tables-chairs'))
      return { error: 'adult tables & chairs are not on the booking link yet (tables-chairs is the kids tables): tell her you will send the link shortly and escalate her exact choice (guests, items, prices) so Marsha makes it' };
    if (!packageId && !services.length) return { error: 'pick a package or at least one add-on' };
    if (packageId) {
      const ok = await pool.query(`SELECT 1 FROM packages WHERE id = $1`, [packageId]);
      if (!ok.rowCount) return { error: `no package with id ${packageId}` };
    }
    if (services.length) {
      // Audit 11 Dec: the 1,500 small stand is gone (owner, 9 Dec), even though its row is still active.
      const retired = services.filter((x: { serviceId: string }) => RETIRED_SERVICE_IDS.includes(x.serviceId)).map((x: { serviceId: string }) => x.serviceId);
      if (retired.length) return { error: `${retired.join(', ')} is no longer offered (owner, 9 Dec: no 1,500 stand): use backdropM, the main stand at AED 1,650` };
      const known = await pool.query<{ id: string }>(`SELECT id FROM services WHERE id = ANY($1) AND active`, [services.map((x: { serviceId: string }) => x.serviceId)]);
      const missing = services.filter((x: { serviceId: string }) => !known.rows.some((k) => k.id === x.serviceId)).map((x: { serviceId: string }) => x.serviceId);
      if (missing.length) return { error: `unknown or inactive service id(s): ${missing.join(', ')} — use ids from the services table` };
      const sp = await pool.query<{ id: string; price_fils: number }>(`SELECT id, price_fils FROM services WHERE id = ANY($1)`, [services.map((x: { serviceId: string }) => x.serviceId)]);
      const off = sp.rows.filter((r) => CATALOG_FILS[r.id] != null && Number(r.price_fils) !== CATALOG_FILS[r.id]).map((r) => r.id);
      if (off.length) return { error: `the system price of ${off.join(', ')} differs from the catalogue: no link; tell her you will send the final total shortly and escalate her exact choice` };
    }
    const themeId = String(input?.themeId ?? '').trim() || null;
    if (themeId) {
      const ok = await pool.query(`SELECT 1 FROM themes WHERE id = $1`, [themeId]);
      if (!ok.rowCount) return { error: `no theme with id ${themeId}` };
    }
    const newTheme = !themeId ? String(input?.newTheme ?? '').trim() : '';
    let deliveryFils: number | null = null, deliveryNote = '';
    if (input?.deliveryDiscount === true) {
      const pct = await deliveryDiscountPct();
      if (pct == null) return { error: 'the delivery discount amount is not set yet: tell her you are checking and escalate' };
      const z = await pool.query<{ fee_fils: number | null }>(`SELECT fee_fils FROM delivery_zones WHERE available AND lower(emirate) = lower($1) LIMIT 1`, [String(input?.emirate ?? '')]);
      const fee = Number(z.rows[0]?.fee_fils ?? NaN);
      if (!Number.isFinite(fee)) return { error: 'unknown emirate for delivery (use delivery_zones.emirate)' };
      deliveryFils = Math.round(fee * (100 - pct) / 100);
      deliveryNote = `delivery AED ${fee / 100} → AED ${deliveryFils / 100} (discount for paying in full on the link)`;
    }
    // Owner, 7 Dec: the package offer she got after going quiet (that package, within 48 hours): its price and free delivery.
    let offerDiscount = 0;
    if (input?.packageOffer === true && packageId && phone) {
      const { PACKAGE_OFFER } = await import('./silentOffer.js');
      // A little grace past the 24 hours we told her, for a customer who said yes just in time.
      const got = await pool.query<{ package: string }>(`SELECT package FROM ai_silent_offers WHERE phone9 = right(regexp_replace($1,'\\D','','g'),9) AND ok AND sent_at > now() - interval '26 hours'`, [phone]).catch(() => ({ rows: [] as { package: string }[] }));
      const po = PACKAGE_OFFER[got.rows[0]?.package as keyof typeof PACKAGE_OFFER];
      if (!po || got.rows[0]?.package !== packageId) return { error: 'she did not get the package offer for this package in the last 24 hours: use the normal price' };
      const cur = await pool.query<{ price_fils: number }>(`SELECT price_fils FROM packages WHERE id = $1`, [packageId]);
      offerDiscount = Math.max(0, Number(cur.rows[0]?.price_fils ?? po.was) - po.fils); deliveryFils = 0; deliveryNote = 'free delivery (package offer)';
    }
    // Owner, 10 Dec (+971 54 540 0020): the owner can waive the 800 new-theme fee for one customer, as a discount.
    let waived = false;
    if (newTheme && input?.waiveNewThemeFee === true) {
      if (!phone || !(await ownerNoteFor(phone)).waiveNewTheme) return { error: 'the owner did not waive the new-theme fee for this customer: keep the 800' };
      offerDiscount += NEW_THEME_FILS; waived = true;
    }
    // Owner, 9 Dec: a discounted offer (free or cheaper delivery, the package offer) is paid in full through Ziina only.
    const fullPaymentOnly = offerDiscount > 0 || deliveryNote !== '';
    const o = await createOffer({ fullPaymentOnly, celebrationType: celebration, packageId, services, themeId,
      customItems: kioskUpgradeItems(input?.kioskUpgrades), discountFils: offerDiscount, deliveryFils, customThemeFils: newTheme ? NEW_THEME_FILS : (themeId ? THEME_SURCHARGE_FILS[themeId] ?? 0 : 0), refImages: [], createdBy: `Sheikha (covering for Marsha)${newTheme ? `, new theme: ${newTheme}` : ''}` } as any);
    const base = (config.publicAppUrl || '').replace(/\/$/, '');
    return { link: `${base}/?offer=${o.token}`, total: `${o.totalDisplay} (delivery ${o.deliveryAuto ? 'is added on the link from her address' : o.deliveryDisplay})`,
      items: o.items, ...(newTheme ? { newTheme: waived ? `${newTheme}: AED 800 new-theme fee, waived as a discount (total already without it)` : `${newTheme}: AED 800 new-theme fee included` } : {}),
      ...(themeId && THEME_SURCHARGE_FILS[themeId] ? { themeFee: `theme fee AED ${THEME_SURCHARGE_FILS[themeId] / 100} included (big setup)` } : {}), ...(deliveryNote ? { delivery: deliveryNote } : {}), ...(fullPaymentOnly ? { payment: 'full payment only, by card or Apple Pay on the link (Ziina): Tabby and Tamara are not available with this offer' } : {}) };
  } catch (e) { return { error: (e as Error).message }; }
}

/** Review 10 Dec: a company / office / budget-and-guests chat is not a kids party; added to campaigns' NON_KIDS_RE (Postgres regex). */
// Sweep 12 Dec (…2915: a hospital's Christmas food stations): event words that are never a kids birthday.
export const BUSINESS_EXTRA_RE = '(company|corporate|office|budget|employees|hospital|clinic|christmas|food stations?|live stations?|attendants|شركة|موظفين|ميزانية|كريسماس)';
/** Review 12 Dec (findings 2, 4): words in HER messages that make the chat an event / catering enquiry (Postgres regex). */
export const EVENT_CHAT_EXTRA_RE = '(stations?\\M|quotation|catering|tree lighting|activation|attendees|\\mpax\\M|كوتيشن|عرض سعر|ستيشن)';
export const THEME_ONLY_Q = /((ثيم|theme)\S*.{0,20}(بدون|بلا|without|من غير)\s*(ال)?(باق|باك|بكج|بكيج|package))|((بس|only|just)\s*(ال)?(ثيم|theme))|(theme only)|((ثيم|theme)\S*\s*(بروحه|alone|only))/i;
async function themeOnlyFastReply(msg: InboundMessage, id: string | number): Promise<boolean> {
  if (!THEME_ONLY_Q.test(msg.text)) return false;
  // Owner, 8 Dec: adult guests → ask first (rule 1c), not the kids-only options.
  if (/كبار|adults?|grown ?ups/i.test(msg.text)) return false;
  const p9 = tail9(msg.phone);
  const { NON_KIDS_RE } = await import('./campaigns.js');
  const chk = await pool.query<{ nonkids: boolean; sent: boolean; salaam: boolean; ar: boolean }>(`SELECT
      EXISTS (SELECT 1 FROM whatsapp_messages x WHERE right(regexp_replace(x.phone,'\\D','','g'),9) = $1 AND x.direction = 'in' AND x.body ~* '${NON_KIDS_RE}|${BUSINESS_EXTRA_RE}|${EVENT_CHAT_EXTRA_RE}') nonkids,
      EXISTS (SELECT 1 FROM whatsapp_messages x WHERE right(regexp_replace(x.phone,'\\D','','g'),9) = $1 AND x.direction = 'out' AND x.created_at > now() - interval '7 days'
                AND (x.body LIKE '%أكيد نسوي ثيم بدون باقات%' OR x.body LIKE '%we do the theme without a package%')) sent,
      EXISTS (SELECT 1 FROM whatsapp_messages x WHERE right(regexp_replace(x.phone,'\\D','','g'),9) = $1 AND x.direction = 'in' AND x.created_at > now() - interval '30 minutes' AND x.body ~ 'سلام') salaam,
      EXISTS (SELECT 1 FROM whatsapp_messages x WHERE right(regexp_replace(x.phone,'\\D','','g'),9) = $1 AND x.direction = 'in' AND x.created_at > now() - interval '1 day' AND x.body ~ '${ARABIC_LETTER_SQL}') ar`, [p9]);
  const c = chk.rows[0];
  if (!c || c.nonkids || c.sent) return false;
  const ar = c.ar || /[\u0621-\u064A]/.test(msg.text);
  const text = ar ? `${c.salaam ? 'وعليكم السلام حبيبتي 💕' : 'هلا يا قلبي 💕'}\n${THEME_ONLY_AR}` : `Hi dear 💕\n${THEME_ONLY_EN}`;
  const { sendFrom0777 } = await import('../integrations/d360.js');
  let a: { ok: boolean; messageId?: string } = { ok: false };
  const parts = splitForWhatsApp(text);
  for (let i = 0; i < parts.length; i++) {
    if (i) await new Promise((ok) => setTimeout(ok, 1500));
    a = await sendFrom0777(msg.phone, parts[i]!);
    if (!a.ok) break;
    await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
      [msg.phone, a.messageId ?? `sheikha-${id}-themeonly-${i}`, parts[i]]).catch(() => {});
  }
  await pool.query(`UPDATE ai_customer_replies SET reply=$2, status=$3 WHERE id=$1`, [id, text, a.ok ? 'sent' : 'send_failed']);
  return true;
}

/** Owner, 8 Dec: the theme an ad headline is about («الباقة الذهبية بثيم الفيونكة 🎀» → «ثيم الفيونكة 🎀» / "bow theme"). */
export function adThemeName(headline: string): { ar: string; en: string } | null {
  const key = themesNamedIn(headline)[0];
  if (!key) return null;
  const m = headline.match(/ثيم\s+(ال)?[\u0621-\u064A]+/);
  const ar = (m ? m[0].replace(/^ثيم\s+(?!ال)/, 'ثيم ال') : `ثيم ${key}`) + (/🎀/.test(headline) ? ' 🎀' : '');
  return { ar, en: `${key.replace(/\b\w/g, (c) => c.toUpperCase())} theme` };
}

/** Owner, 9 Dec: «How much is the Bow Theme party» / «بكم ثيم الفيونكة» — a price question about ONE theme.
 * Answer: the package cards + «we can do that theme on the package you like» + «we have other themes too»
 * (the theme list only if she asks for it). */
export const THEME_PRICE_RE = /(^|[\s،,؟?])(كم|بكم|بجم|سعر|السعر|اسعار|أسعار|الاسعار|الأسعار|تكلف\S*)(?=$|[\s،,؟?])|how much|\bprices?\b|\bcosts?\b|\brates?\b/i;
export function askedThemeName(text: string): { ar: string; en: string } | null {
  const t = String(text ?? '');
  const keys = themesNamedIn(t);
  if (keys.length !== 1 || !THEME_PRICE_RE.test(t)) return null;
  const alias = THEME_ALIASES.find(([re, k]) => k === keys[0] && re.test(t));
  const m = alias ? t.match(alias[0]) : null;
  const word = (m?.groups?.w ?? m?.[0] ?? '').trim();
  const arWord = /[\u0621-\u064A]/.test(word) ? word.replace(/^(ال)?/, 'ال') : '';
  const ar = arWord ? `ثيم ${arWord}` : `ثيم ${keys[0]}`;
  return { ar: ar + (keys[0] === 'bow' ? ' 🎀' : ''), en: `${keys[0].replace(/\b\w/g, (c) => c.toUpperCase())} theme` };
}

/** «ثيم كيبوب» / «Kpop Demon Hunter theme»: the first Arabic word of the theme's alias. */
export function themeDisplayName(key: string): { ar: string; en: string } {
  const arWord = THEME_AR_NAME[key] || undefined;
  return { ar: `ثيم ${arWord ?? key}${key === 'bow' ? ' 🎀' : ''}`, en: `${key.replace(/\b\w/g, (c) => c.toUpperCase())} theme` };
}
/** Owner, 9 Dec: a customer writing about a refund (Sheikha never answers these). */
export const REFUND_RE = /refund|money back|charge ?back|reimburse|ريفاند|ريفند|رفاند|استرجاع|استرداد|ترجعون (لي|لنا)? ?(الفلوس|المبلغ)|رجعوا (لي|لنا)? ?(الفلوس|المبلغ)|إرجاع المبلغ|ارجاع المبلغ|رجعولي|ترجعولي/i;
/** Owner, 9 Dec: the main stand alone (no package), Medium Main Backdrop. */
export const MAIN_STAND_ONLY_AED = '1,650';
export function catalogOrderTexts(theme: { ar: string; en: string } | null, ar: boolean): { intro: string; line: string } {
  return ar
    ? { intro: `أكيد يا قلبي نقدر نسوي لكم ${theme ? theme.ar : 'هالثيم'} على الباقة اللي تختارينها 💕 وهذي باقاتنا:`,
        line: `ونقدر نسويه لكم بدون باقة بعد: الستاند الرئيسي بـ ${MAIN_STAND_ONLY_AED} درهم 🎈\nإذا عجبتج أي باقة خبريني 💕` }
    : { intro: `Of course dear, we can do ${theme ? 'the ' + theme.en : 'this theme'} on the package you choose 💕 Here are our packages:`,
        line: `We can also do it without a package: the main stand is AED ${MAIN_STAND_ONLY_AED} 🎈\nIf you like any package, just let me know 💕` };
}
/**
 * Owner, 9 Dec («هذا هو الرد المعتمد»): a customer who sends a theme design (a catalogue order) gets «yes, we can
 * do it on the package you choose», the 3 package cards, and the main stand alone at 1,650 without a package.
 */
async function catalogOrderFastReply(msg: InboundMessage, id: string | number): Promise<boolean> {
  const { CATALOG_ORDER } = await import('../integrations/whatsapp.js');
  if (!String(msg.text ?? '').startsWith(CATALOG_ORDER)) return false;
  const p9 = tail9(msg.phone);
  const burst = await pool.query<{ b: string }>(`SELECT body b FROM whatsapp_messages WHERE right(regexp_replace(phone,'\\D','','g'),9) = $1 AND direction = 'in'
      AND created_at > now() - interval '10 minutes' ORDER BY created_at DESC LIMIT 6`, [p9]).catch(() => ({ rows: [] as { b: string }[] }));
  const all = [msg.text, ...burst.rows.map((r) => r.b ?? '')].join(' \n ').replace(/[-_]/g, ' ');
  const key = themesNamedIn(all)[0];
  const theme = key ? themeDisplayName(key) : null;
  const ar = !(await readsEnglish(msg.phone, burst.rows.map((r) => r.b ?? '').join(' ').replace(/\[[^\]]*\]/g, ' ')));
  const t = catalogOrderTexts(theme, ar);
  const { sendFrom0777, sendImage0777 } = await import('../integrations/d360.js');
  const log = async (mid: string | undefined, body: string, tag: string) => pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
    [msg.phone, mid ?? `sheikha-${id}-${tag}`, body]).catch(() => {});
  const i0 = await sendFrom0777(msg.phone, t.intro);
  if (i0.ok) await log(i0.messageId, t.intro, 'order-intro');
  const shot: Array<string | undefined> = [];
  for (const url of (ar ? PACKAGE_PHOTOS : PACKAGE_PHOTOS_EN)) {
    const im = await sendImage0777(msg.phone, url).catch(() => ({ ok: false } as { ok: boolean; messageId?: string }));
    if (im.ok) { await log(im.messageId, '[photo]', `order-${url.slice(-10)}`); shot.push(im.messageId); }
  }
  await waitPhotos(shot);
  const a = await sendFrom0777(msg.phone, t.line);
  if (a.ok) await log(a.messageId, t.line, 'order-line');
  await pool.query(`UPDATE ai_customer_replies SET reply=$2, status=$3 WHERE id=$1`, [id, `${t.intro}\n${t.line}`, a.ok ? 'sent' : 'send_failed']);
  return true;
}

/** A general question about the packages or their prices (incl. the ad's «more info on this»). */
// Night review 9 Dec: «كم» / «شو» only as words of their own («عندكم الباقة الفضية يوم 12؟» is not a price list ask).
export const PACKAGES_Q = new RegExp(`((${KAM_WORD}|سعر|اسعار|أسعار|تفاصيل|how much|price|prices|cost|details).{0,20}(باق|باك|بكج|بكيج|package))`
  + `|((باق|باكج|بكج|بكيج|packages?).{0,20}(${KAM_WORD}|سعر|اسعار|أسعار|price|cost|how much))`
  + `|((${WHAT_WORD}).{0,15}(باق|باك|بكج|بكيج|packages?))`
  + '|((باق|بكج|بكيج|packages?).{0,15}(المتوفر|available|you have|عندكم))|(more info on this)'
  + '|(^\\s*(الباقات|الباقه|الباقة|packages?|prices?|الأسعار|الاسعار)\\s*[?؟]?\\s*$)', 'iu');
/**
 * Night review 9 Dec (a customer, 8 Dec 20:08: «شو الاوفر للباقه الذهبيه ومع شوه نطلب» got the 3 cards and all
 * 30 themes): a question about ONE package, an offer or a booking is not «send me your packages»; the full answer takes it.
 */
/** Owner, 10 Dec (a mum listed 8 things she wants and got the 3 package cards): a list of specific items is a custom quote. */
/** The escalation is about making her booking / payment link (Tabby, Tamara, confirmation link). */
// Review 11 Dec (…5807, Marsha: «she haven't confirmed the booking, don't ask for tabby link»): «نسويها؟» (shall we
// do it?) in a plain question matched «نسويه» and sent Marsha «make her link now» 3 times. Only link / payment words count.
export const LINK_NEEDED_RE = /(لينك|رابط|link|تابي|tabby|تمارا|tamara|payment link)/i;
/** Audit 11 Dec (3 «make her link now» alerts for a customer who had already paid): she says she paid → a payment check, not a link. */
export const PAID_ALREADY_RE = /(دفعت|دفعنا|حولت|حوّلت|وصل الدفع|وصلكم|سكرين|screenshot|already paid|she paid|has paid|paid already|transferred)/i;

export function isItemizedRequest(text: string): boolean {
  const lines = String(text ?? '').split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const items = lines.filter((l) => /^(\d+[.)\-]|[-•*⁠]|[\u2060]?\d+\.)/.test(l.replace(/^[\u2060\s]+/, '')));
  return items.length >= 3 || (lines.length >= 5 && String(text).length > 220);
}
export const BACKDROP_Q = /back ?drop|backdrop|ستاند|استاند|خلفي|خلفية|باك ?دروب|\bstand\b|balloon arch|قوس/i;
export const MAIN_STAND_Q = /back ?drop|backdrop|ستاند|استاند|خلفي|خلفية|باك ?دروب|\bstand\b/i;
export const OTHER_STAND_RE = /cake|كيك|burger|برجر|برغر|kiosk|كشك|كيوسك|welcome|ترحيب|popcorn|بوب ?كورن|candy|حلاو|ice ?cream|ايس ?كريم|آيس ?كريم|hot ?dog|هوت ?دوق|corn|ذرة|nachos|ناتشوز|pancake|بان ?كيك|chocolate|شوكولا|food|أكل|اكل|station|ستيشن|قوس|arch/i;
export const ONE_PACKAGE_Q = /برونز|فضي|ذهبي|\bbronze\b|\bsilver\b|\bgold(en)?\b|اوفر|أوفر|عرض|خصم|\boffers?\b|discount|احجز|أحجز|نحجز|بحجز|\bbook(ing)?\b/iu;
/**
 * Owner, 10 Dec («إذا كان للأطفال تقول هذا سعر الخلفية ونقدر نسوي على الباقات. إذا مطرشة الباقات قبل ما تطرش مرة ثانية،
 * إذا مب مطرشة تطرش»): a kids' question about the backdrop / main stand price gets AED 1,650 straight away, «and we can
 * also do it on our packages», with the 3 package cards only if she hasn't had them in the last 7 days.
 */
async function backdropFastReply(msg: InboundMessage, id: string | number): Promise<boolean> {
  const text = msg.text ?? '';
  // Review 12 Dec (finding 25): «عندكم ستاند كيك؟» (the «كم» inside «عندكم»), «How much is the burger stand?» and «قوس
  // البالونات» are not the main stand: the price word is a whole word, and a cake / kiosk / welcome stand or an arch goes
  // to the full answer.
  if (isItemizedRequest(text) || !MAIN_STAND_Q.test(text) || OTHER_STAND_RE.test(text)
    || !new RegExp(`how much|price|cost|${KAM_WORD}|بكم|بجم|سعر|اسعار|أسعار`, 'iu').test(text)) return false;
  const p9 = tail9(msg.phone);
  const { NON_KIDS_RE } = await import('./campaigns.js');
  const chk = await pool.query<{ nonkids: boolean; sent: boolean; ar: boolean }>(`SELECT
      EXISTS (SELECT 1 FROM whatsapp_messages x WHERE right(regexp_replace(x.phone,'\\D','','g'),9) = $1 AND x.direction = 'in' AND x.body ~* '${NON_KIDS_RE}|${BUSINESS_EXTRA_RE}|${EVENT_CHAT_EXTRA_RE}') nonkids,
      EXISTS (SELECT 1 FROM whatsapp_messages x WHERE right(regexp_replace(x.phone,'\\D','','g'),9) = $1 AND x.direction = 'out' AND x.created_at > now() - interval '7 days'
                AND (x.body ILIKE '%Here are our packages%' OR x.body LIKE '%وهذي باقاتنا%' OR x.body LIKE '%نقدم لكم 3 باقات%' OR x.body ILIKE '%we have 3 different packages%'
                     OR x.body LIKE '%هذي الباقات المتوفرة عندنا%' OR x.body LIKE 'عندنا أكثر من 30 ثيم%' OR x.body ILIKE 'We have 30+%')) sent,
      EXISTS (SELECT 1 FROM whatsapp_messages x WHERE right(regexp_replace(x.phone,'\\D','','g'),9) = $1 AND x.direction = 'in' AND x.created_at > now() - interval '1 day' AND x.body ~ '${ARABIC_LETTER_SQL}') ar`, [p9])
    .catch(() => ({ rows: [] as { nonkids: boolean; sent: boolean; ar: boolean }[] }));
  const c = chk.rows[0];
  if (!c || c.nonkids) return false; // another kind of party: the full answer handles it
  const ar = c.ar || /[\u0621-\u064A]/.test(text);
  const keys = themesNamedIn(text);
  const th = keys.length === 1 ? keys[0]!.replace(/\b\w/g, (x) => x.toUpperCase()) : '';
  const line = ar
    ? `الستاند الرئيسي${th ? ` بثيم ${th}` : ''} بـ 1,650 درهم حبيبتي 💕 يشمل الخلفية والبالونات واسم طفلج و3 ستاندات كيك.\nونقدر بعد نسويه على الباقات${c.sent ? ' اللي طرشتها لج 🎀' : '، وهذي باقاتنا:'}`
    : `The main stand${th ? ` in the ${th} theme` : ''} is AED 1,650, dear 💕 It includes the backdrop, balloons, your child's name and 3 cake stands.\nWe can also do it on our packages${c.sent ? ', the ones I sent you 🎀' : '. Here they are:'}`;
  const { sendFrom0777, sendImage0777 } = await import('../integrations/d360.js');
  const log = async (mid: string | undefined, body: string, tag: string) => pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
    [msg.phone, mid ?? `sheikha-${id}-${tag}`, body]).catch(() => {});
  const a = await sendFrom0777(msg.phone, line);
  if (a.ok) await log(a.messageId, line, 'backdrop');
  if (a.ok && !c.sent) {
    const shot: Array<string | undefined> = [];
    for (const url of (ar ? PACKAGE_PHOTOS : PACKAGE_PHOTOS_EN)) {
      const im = await sendImage0777(msg.phone, url).catch(() => ({ ok: false } as { ok: boolean; messageId?: string }));
      if (im.ok) { await log(im.messageId, '[photo]', url.slice(-10)); shot.push(im.messageId); }
    }
    await waitPhotos(shot);
  }
  await pool.query(`UPDATE ai_customer_replies SET reply=$2, status=$3 WHERE id=$1`, [id, line, a.ok ? 'sent' : 'send_failed']).catch(() => {});
  return a.ok;
}
/** The price, in words, for «how much is the X theme» (the package prices are on the cards). */
export function themePriceLine(key: string, ar: boolean): string {
  const polo = key === 'Polo';
  if (ar) return polo
    ? `ثيم بولو عليه 1,200 درهم إضافية على سعر الباقة، والستاند الرئيسي بروحه بـ 2,200 درهم 💕\n`
    : `الثيم ما عليه أي رسوم إضافية، السعر هو سعر الباقة اللي تختارينها (الأسعار في الصور)، والستاند الرئيسي بروحه بـ ${MAIN_STAND_ONLY_AED} درهم 💕\n`;
  return polo
    ? 'The Polo theme is AED 1,200 extra on the package price, and the main stand alone is AED 2,200 💕\n'
    : `The theme has no extra cost: the price is the package you choose (prices are on the cards), and the main stand alone is AED ${MAIN_STAND_ONLY_AED} 💕\n`;
}
/** «400», «15», «12/12», «4,000»: a short answer to our question, never a packages enquiry. */
export const BARE_ANSWER_RE = /^\s*[\d٠-٩][\d٠-٩\s,.\/\-+]{0,12}\s*(kids|guests|people|pax|persons|اطفال|أطفال|طفل|ضيف|شخص|نفر)?\s*$/iu;
export const ACTIVITIES_Q = /activit|اكتفت|أكتفت|ورشة|ورشه|workshop|bracelet|اساور|أساور|slime|سلايم|tote|bedazzl/i;
async function packagesFastReply(msg: InboundMessage, id: string | number): Promise<boolean> {
  const p9 = tail9(msg.phone);
  // Messages come in bursts («شو الثيمات المتوفرة» then «و شو البكجات المتوفرة»): look at the last few minutes.
  // Sweep 12 Dec (…2915: «400» answered our «How many guests?», but her first message, already answered, said «package
  // price», and she got the kids packages): only her messages AFTER our last reply belong to this burst.
  const burst = await pool.query<{ b: string }>(`SELECT body b FROM whatsapp_messages i WHERE right(regexp_replace(i.phone,'\\D','','g'),9) = $1 AND i.direction = 'in'
      AND i.created_at > now() - interval '10 minutes'
      AND i.created_at > COALESCE((SELECT max(o.created_at) FROM whatsapp_messages o WHERE right(regexp_replace(o.phone,'\\D','','g'),9) = $1 AND o.direction = 'out'
                                    AND btrim(COALESCE(o.body,'')) NOT IN ('', '[photo]')), '-infinity'::timestamptz)
      ORDER BY i.created_at DESC LIMIT 4`, [p9]).catch(() => ({ rows: [] as { b: string }[] }));
  // A bare number (a guest count, a date, a budget) answers our last question: the full answer handles it.
  if (BARE_ANSWER_RE.test(msg.text ?? '')) return false;
  // Owner, 10 Dec («قالت ثيم باك دروب، ما عطتها سعر الباك دروب 1650، عطتها باقات»): a question about the backdrop /
  // main stand alone is answered with its price by the full answer, never with the package cards.
  if (BACKDROP_Q.test(msg.text) || isItemizedRequest(msg.text)) return false;
  // Review 10 Dec: activities beat packages: a burst about activities / workshops is answered by the full answer
  // (rule 8, sendActivityPages), never by the package cards.
  if ([msg.text, ...burst.rows.map((r) => r.b ?? '')].some((t) => ACTIVITIES_Q.test(t ?? ''))) return false;
  const asked = askedThemeName(msg.text);
  if (!asked && !PACKAGES_Q.test(msg.text) && !burst.rows.some((r) => PACKAGES_Q.test(r.b ?? ''))) return false;
  if ([msg.text, ...burst.rows.map((r) => r.b ?? '')].some((t) => ONE_PACKAGE_Q.test(t))) return false;
  // Owner, 8 Dec («عندج موانا» after the ad's «more info»): her newest message asks something else (a theme,
  // a question): the full answer handles it, not the fixed package reply.
  if (!asked && !PACKAGES_Q.test(msg.text) && (themesNamedIn(msg.text).length || OTHER_THEME_RE.test(msg.text) || /[?؟]|عندج|عندكم|تسوون|do you have/i.test(msg.text))) return false;
  const { NON_KIDS_RE } = await import('./campaigns.js');
  const chk = await pool.query<{ nonkids: boolean; sent: boolean; ar: boolean }>(`SELECT
      EXISTS (SELECT 1 FROM whatsapp_messages x WHERE right(regexp_replace(x.phone,'\\D','','g'),9) = $1 AND x.direction = 'in' AND x.body ~* '${NON_KIDS_RE}|${BUSINESS_EXTRA_RE}|${EVENT_CHAT_EXTRA_RE}') nonkids,
      EXISTS (SELECT 1 FROM whatsapp_messages x WHERE right(regexp_replace(x.phone,'\\D','','g'),9) = $1 AND x.direction = 'out' AND x.created_at > now() - interval '7 days'
                AND (x.body LIKE 'عندنا أكثر من 30 ثيم%' OR x.body ILIKE 'We have 30+%' OR x.body LIKE '%هذي الباقات المتوفرة عندنا%' OR x.body LIKE '%نقدم لكم 3 باقات مختلفة%'
                     -- Owner, 10 Dec (+971 50 828 2390 got the 3 cards twice, 7 minutes apart): the ad-theme intro counts too.
                     OR x.body LIKE '%وهذي باقاتنا%' OR x.body ILIKE '%Here are our packages%' OR x.body ILIKE '%we have 3 different packages%')) sent,
      EXISTS (SELECT 1 FROM whatsapp_messages x WHERE right(regexp_replace(x.phone,'\\D','','g'),9) = $1 AND x.direction = 'in' AND x.created_at > now() - interval '1 day' AND x.body ~ '${ARABIC_LETTER_SQL}') ar`, [p9]);
  const c = chk.rows[0];
  // Another kind of party, or she already has the cards and the list: the normal answer handles it.
  if (!c || c.nonkids || c.sent) return false;
  // The ad's «Hello! Can I get more info on this?» is Meta's English auto-text under an Arabic ad: answer in Arabic.
  const ar = c.ar || /[\u0621-\u064A]/.test(msg.text) || /more info on this/i.test(msg.text);
  // Owner, 8 Dec: she came from a theme ad (e.g. «الباقة الذهبية بثيم الفيونكة»): yes to that theme on any package,
  // the package cards, and «we have other themes too» (no theme list).
  const ad = (await pool.query<{ h: string | null }>(`SELECT source_headline h FROM whatsapp_leads WHERE right(phone,9) = $1 AND source_headline IS NOT NULL
      ORDER BY updated_at DESC NULLS LAST LIMIT 1`, [p9]).catch(() => ({ rows: [] as { h: string | null }[] }))).rows[0]?.h ?? '';
  const adTheme = asked ?? adThemeName(ad);
// Owner, 9 Dec: when WhatsApp hides her first message (no text, no ad), the general reply goes out as usual
  // (the 3 packages + the theme list); the list is left out only when she asked about one theme.
  const { sendFrom0777, sendImage0777 } = await import('../integrations/d360.js');
  const log = async (mid: string | undefined, body: string, tag: string) => pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
    [msg.phone, mid ?? `sheikha-${id}-${tag}`, body]).catch(() => {});
  // Owner, 8 Dec: «أكيد نقدم لكم 3 باقات مختلفة», the 3 cards, «ونسوي لكم أي ثيم… على الباقة اللي تختارونها», the theme list.
  const intro = adTheme
    ? (ar ? `هلا يا قلبي 💕 أكيد نقدر نسوي لج ${adTheme.ar} على الباقة اللي تختارينها، وهذي باقاتنا:` : `Hi dear 💕 Of course, we can do the ${adTheme.en} on the package you choose. Here are our packages:`)
    : (ar ? 'هلا يا قلبي 💕 أكيد، نقدم لكم 3 باقات مختلفة' : 'Hi dear 💕 Of course, we have 3 different packages');
  const i0 = await sendFrom0777(msg.phone, intro);
  if (i0.ok) await log(i0.messageId, intro, 'intro');
  const shot: Array<string | undefined> = [];
  for (const url of (ar ? PACKAGE_PHOTOS : PACKAGE_PHOTOS_EN)) {
    const im = await sendImage0777(msg.phone, url).catch(() => ({ ok: false } as { ok: boolean; messageId?: string }));
    if (im.ok) { await log(im.messageId, '[photo]', url.slice(-10)); shot.push(im.messageId); }
  }
  await waitPhotos(shot);
  // Sweep 12 Dec (947 / 952: «How much is the Bow Theme party» got no price at all): a price question about one theme
  // gets the price in words too: the theme costs nothing extra (Polo +1,200), and the main stand alone.
  const priceLine = asked ? themePriceLine(themesNamedIn(msg.text)[0] ?? '', ar) : '';
  const line = adTheme
    ? (ar ? `${priceLine}وعندنا ثيمات ثانية بعد إذا حابة تختارين منهم ✨\nإذا عجبتج أي باقة خبريني، أو إذا عندج أي سؤال قولي لي 💕`
      : `${priceLine}We have other themes too if you would like to choose one ✨\nIf you like any package let me know, or if you have any question just tell me 💕`)
    : (ar ? 'ونسوي لكم أي ثيم تحبونه على الباقة اللي تختارونها، وهذي لستة الثيمات:'
      : 'And we can do any theme you like on the package you choose. Here is the list of themes:');
  const a = await sendFrom0777(msg.phone, line);
  if (a.ok) await log(a.messageId, line, 'line');
  if (!adTheme) {
    const list = ar ? THEME_LIST_AR : THEME_LIST_EN;
    const t = await sendFrom0777(msg.phone, list);
    if (t.ok) await log(t.messageId, list, 'themes');
  }
  await pool.query(`UPDATE ai_customer_replies SET reply=$2, status=$3 WHERE id=$1`, [id, line, a.ok ? 'sent' : 'send_failed']);
  return true;
}

/** Owner, 8 Dec (Salama): she answered our question with «لا» → close politely, no AI. */
export const DECLINE_RE = /(^|[\s،,.!])(لا+ء?|لأ|no+|nope|nah|no thanks?|ما ?ن?بي|ما ?ابي|ما ?أبي|مب لازم|ما يحتاج|ماله داعي|ما له داعي|not needed|no need)(?=$|[\s،,.!])/i;
const NEGATED_WANT_RE = /(ما|مب|مو|مش|don'?t|do not)\s*(ن|ا|أ)?(بي|بغى|حتاج|want|need)\S*/gi;
const STILL_ASKING_RE = /[?؟]|(^|\s)(كم|بكم|متى|وين|شو|ليش|هل|كيف|ابي|أبي|ابغى|نبي|نبغى|بدال|بدل|غير|سعر|how|what|when|where|why|price|instead|want|can you|could you)(?=$|\s)/i;
// Owner, 8 Dec (Wafaa: «أسعاركم وايد غاليه / شكرا»): she is leaving → close kindly, the door open.
// Owner, 9 Dec (Heba, booked: «مشكورة الغالية» got «نخدمكم في أفراحكم الياية»): «الغالية» is a term of endearment, not «expensive».
export const GOODBYE_RE = /(^|[\s،,.!])(غالي|غاليه|غالية|غاليين|غاليه?ة?\s*وايد)(?=$|[\s،,.!?؟])|expensive|pricey|(over|out of) (our|my|the) budget|ميزانيت|بنفكر|بفكر|بشاور|نشاور|we'?ll think|will think|think about it|maybe later|مرة ثانية|مره ثانيه|المرة الياية|المره اليايه|بعدين نتواصل|next time/i;
const CORRECTION_RE = /(^|[\s،,.!])(اقصد|أقصد|قصدي|قصدج|يعني)(?=$|[\s،,.!?؟])|\bi mean\b/i;
/** «لا حبيبتي لان مافي بنات» (Salama, 8 Dec): a «no» with its reason right after it is still a decline. */
const NO_BECAUSE_RE = /^(لا+ء?|لأ|no+)[\s،,.!]+(\S+\s+)?(لان|لأن|عشان|because|since)(?=$|\s)/i;
/** A decline in more words than a bare «لا / no» («ما نبي», «no thanks», «مب لازم»…). */
const DECLINE_PHRASE_RE = /(^|[\s،,.!])(nope|nah|no thanks?|ما ?ن?بي|ما ?ابي|ما ?أبي|مب لازم|ما يحتاج|ماله داعي|ما له داعي|not needed|no need)(?=$|[\s،,.!])/i;
export function closeKind(texts: string[]): 'decline' | 'goodbye' | null {
  const all = texts.join(' \n ').trim();
  if (!all || all.split(/\s+/).length > 25) return null;
  if (STILL_ASKING_RE.test(all.replace(NEGATED_WANT_RE, ' '))) return null;
  if (GOODBYE_RE.test(all)) return 'goodbye';
  // Review 10 Dec: «لا، أقصد …» is a correction, never a decline; and a bare «لا / no» declines only in a 1–3 word message.
  if (CORRECTION_RE.test(all)) return null;
  const declines = texts.map((t) => String(t ?? '').trim()).filter((t) => DECLINE_RE.test(t));
  return declines.some((t) => DECLINE_PHRASE_RE.test(t) || t.split(/\s+/).filter(Boolean).length <= 3 || NO_BECAUSE_RE.test(t)) ? 'decline' : null;
}
export function isDeclineBurst(texts: string[]): boolean {
  return closeKind(texts) !== null;
}
export function declineCloseText(texts: string[]): string {
  const all = texts.join(' ');
  const ar = /[\u0621-\u064A]/.test(all);
  const salaam = /سلام/.test(all) ? 'وعليكم السلام، ' : '';
  if (closeKind(texts) === 'goodbye') {
    return ar ? `${salaam}ولا يهمج حبيبتي 💕 حياكم الله أي وقت، وإن شاء الله نخدمكم في أفراحكم الياية`
      : 'No worries dear 💕 You are welcome anytime, and we hope to celebrate with you soon';
  }
  if (!ar) return 'Noted dear, thank you 💕 If you need anything else, just let me know';
  // Owner, 8 Dec: an Arabic reply is all Arabic (no «noted» in the middle).
  return `${/سلام/.test(all) ? 'وعليكم السلام حبيبتي، تمام' : 'تمام حبيبتي'}، ولا يهمج 💕 وإذا حابة أي شي ثاني خبريني`;
}
/** She has a booking that hasn't happened yet. */
export async function hasUpcomingBooking(phone: string): Promise<boolean> {
  const r = await pool.query(`SELECT 1 FROM events e JOIN customers c ON c.id = e.customer_id
      WHERE (right(regexp_replace(COALESCE(c.phone,''),'\\D','','g'),9) = $1 OR right(regexp_replace(COALESCE(c.backup_phone,''),'\\D','','g'),9) = $1)
        AND e.cancelled_at IS NULL AND e.event_date >= (now() AT TIME ZONE 'Asia/Dubai')::date LIMIT 1`, [tail9(phone)]).catch(() => ({ rowCount: 0 }));
  return Boolean(r.rowCount);
}
/** Her messages since our last one, when our last one (automatic, last 48h) asked her something. */
async function declineBurst(phone: string): Promise<string[] | null> {
  const r = await pool.query<{ q: boolean; recent: boolean; texts: string[] | null }>(`WITH o AS (
      SELECT created_at, id, sent_by, body FROM whatsapp_messages WHERE right(regexp_replace(phone,'\\D','','g'),9) = $1 AND direction = 'out'
        AND COALESCE(line,'0777') = '0777' AND body <> '[photo]' ORDER BY created_at DESC, id DESC LIMIT 1)
    SELECT (o.sent_by = 'agent' AND o.created_at > now() - interval '48 hours' AND o.body ~ '[?؟]') q, (o.created_at > now() - interval '48 hours') recent,
      (SELECT array_agg(i.body ORDER BY i.created_at, i.id) FROM whatsapp_messages i WHERE right(regexp_replace(i.phone,'\\D','','g'),9) = $1
         AND i.direction = 'in' AND COALESCE(i.line,'0777') = '0777' AND btrim(COALESCE(i.body,'')) <> '' AND (i.created_at, i.id) > (o.created_at, o.id)) texts
    FROM o`, [tail9(phone)]).catch(() => ({ rows: [] as { q: boolean; recent: boolean; texts: string[] | null }[] }));
  const row = r.rows[0];
  if (!row?.texts?.length || row.texts.length > 6) return null;
  const kind = closeKind(row.texts);
  // A «no» closes only after our question; «too expensive, thanks» closes after any recent message of ours.
  return (kind === 'decline' && row.q) || (kind === 'goodbye' && row.recent) ? row.texts : null;
}

/** A reply that spells out two or more package prices (the cards already show them). */
export const LANG_ASK_RE = /english|انجليزي|إنجليزي|انقليزي|إنقليزي|translat|ترجم|understand|افهم|أفهم|ما فهمت/i;
export function packagesRepeated(text: string): boolean {
  const t = String(text ?? '').replace(/[,٬]/g, '');
  return ['3599', '4799', '5999', '3399', '4599', '5899'].filter((p) => t.includes(p)).length >= 2;
}
/**
 * Review 11 Dec (…8967 talked about the Silver and asked «يعني بيكون توتل كم», got «السعر يعتمد على الباقة»): a question
 * about the TOTAL keeps Sheikha's own answer (its catalogue numbers), never the generic «depends on the package» line.
 */
export const TOTAL_Q = new RegExp('توتل|\\btotal\\b|المجموع|مجموع|altogether|بعد الخصم'
  + `|${KAM_WORD}\\s*(بيكون|بيصير|يصير|بتكون|تكون|يكون|بيطلع|يطلع|بتطلع|بتصير)`
  + `|(بيكون|بيصير|يصير|يطلع|بيطلع|بتكون|بتصير)\\s*(${KAM_WORD})`, 'iu');
export function asksTotal(text: string): boolean {
  return TOTAL_Q.test(String(text ?? ''));
}
/** A custom event (school, centre, company, sports day, a big group, several days): Marsha prepares a proposal. */
// Owner, 9 Dec: «ايام» matched «هالايام» (+971 52 644 9090 about Ramadan) and went to Marsha as a proposal.
export const PROPOSAL_RE = /يوم رياضي|يوم مفتوح|فعالي[ةه]|مدرس[ةه]|مركز|شرك[ةه]|جمعي[ةه]|نادي|مؤسس[ةه]|بروبوزل|عرض سعر|يومين|\b\d{3,}\s*(بنت|ولد|طفل|طالب|طالبة|شخص|ضيف|kids|children|students|guests|pax|people)|sports? day|fun day|school|nursery|company|corporate|community|proposal|quotation|several days/i;
/** Our message offered or asked something, so her «yes / ok» is an answer to act on. */
export const OFFER_RE = /[?؟]|\b(i can|i could|shall i|should i|do you want|would you like|want me to)\b|تبين|تبغين|تحبين|حابة|أطرش لج|اطرش لج|أرسل لج|ارسل لج/i;
/** A direct question from the customer (price, what is included, how, when…). */
export const DIRECT_Q_RE = /[?؟]|(^|\s)(كم|بكم|شو|ايش|إيش|وش|متى|وين|كيف|هل|يشمل|تشمل|فيها|سعر|السعر|how|what|when|where|which|price|cost|include[sd]?|included)(?=$|[\s?؟,.!])/i;
/** Owner, 9 Dec: the answer to «how much / what's included» when the cards are already in the chat. */
export function priceDependsAnswer(arabic: boolean): string {
  return arabic ? 'السعر يعتمد على الباقة اللي تختارونها، وعندنا 3 باقات، هي اللي طرشتها لج فوق 💕 كل باقة مكتوب فيها سعرها وشو تشمل.'
    : 'The price depends on the package you choose, dear 💕 We have 3 packages, the ones I sent above, and each card shows its price and everything included.';
}
export function shortPackagesQuestion(arabic: boolean, morning: boolean, _ask = true): string {
  // Owner, 8 Dec: no questions after every message, an open line instead.
  return arabic ? `${morning ? 'صباح الخير يا قلبي 🤍 ' : ''}إذا عجبج أي شي من الباقات خبريني 💕`
    : `${morning ? 'Good morning dear 🤍 ' : ''}If any of the packages caught your eye, just let me know 💕`;
}

/** Owner, 8 Dec: Sheikha checks herself; never «the team is checking». */
export function noTeamCheck(text: string): string {
  return String(text ?? '')
    .replace(/(قاعدة\s+|بـ?)?(أ|ا)?شيك(\s+لج)?\s+مع\s+(ال)?تيم/g, 'خليني أشوف')
    .replace(/(ال)?تيم\s+(بيشوف|بيشيك|بيتأكد)/g, 'بشوف')
    .replace(/\b(check(?:ing)?)((?:\s+(?:this|that|it|the \w+|this \w+))?)\s+with\s+(?:our|the)\s+team\b/gi, '$1$2');
}

/** Owner, 8 Dec: «Can I speak to a person, not AI chatbot». */
export const HUMAN_RE = /((speak|talk|chat) (to|with) (a |an |the |your )?(real )?(person|human|someone|agent|staff|manager|team|owner))|real person|not (an? )?(ai|bot|chat ?bot)|are you (an? )?(bot|ai|robot|real)|chat ?bot|\bbot\b|شخص حقيقي|(اكلم|أكلم|اتكلم|أتكلم|احاكي|أحاكي|ابي|أبي|ابغى|أبغى|ودي)\s+(مع\s+)?(موظف|موظفة|انسان|إنسان|شخص)(?![\u0621-\u064A])|(انتي|إنتي|انتِ|انت|إنت|مب|مو|مش)\s+(انسان|إنسان|موظف|موظفة)(?![\u0621-\u064A])|(ابي|ابا|أبي|أبا|ابغى|أبغى|ابغي|ودي) (اكلم|أكلم|اتكلم|أتكلم|احاكي)|بوت|ذكاء اصطناعي|روبوت|(^|\s)(مب|مو|مش|انتي|انتِ|إنتي|انت|ال)\s*ai(?![a-z])|(?<![a-z])ai(?![a-z]).{0,12}(يخوف|خايف|خايفة|ما ابي|ما أبي|ما ابغى)/i;
/** Review 11 Dec (…6688: «شفت صور هذي بس حسيتهم ذكاء اصطناعي» got «someone from the team will contact you» and the
 * chat was locked to the team for 14 days): saying our PHOTOS look AI / fake is a doubt about the photos, not a request
 * for a person. The full answer handles it (rule in AWAY_SALES_RULES). */
export const PHOTO_DOUBT_RE = /(صور|صوره|صورة|الصور|الصوره|الصورة|photos?|pics?|pictures?|images?|فيديو|video)[^.؟?!\n]{0,40}(ذكاء اصطناعي|(?<![a-z])ai(?![a-z])|fake|edited|فوتوشوب|photoshop|(مب|مو|مش|ماهي|ماهم)\s+حقيقي)|(ذكاء اصطناعي|(?<![a-z])ai(?![a-z])|fake|edited)[^.؟?!\n]{0,30}(صور|الصور|photos?|pics?|pictures?|images?)/i;
/** She asks for a person (HUMAN_RE), and it is not only a doubt about our photos. */
export function wantsPerson(text: string): boolean {
  // The photo doubt is cut out first, so «ابي اكلم موظفة، الصور ذكاء اصطناعي» still asks for a person.
  const t = String(text ?? '').replace(new RegExp(PHOTO_DOUBT_RE.source, 'gi'), ' ');
  return HUMAN_RE.test(t);
}
export const HUMAN_REPLY = { ar: 'أكيد إن شاء الله، خلال دقايق بيتواصل معاج حد من التيم 💕', en: 'Of course dear, someone from our team will reach out to you here within a few minutes 💕' };
/** Audit 11 Dec (a 4:26 AM «within a few minutes» waited 4 hours 45 minutes): at night we never promise minutes. */
export const HUMAN_REPLY_NIGHT = { ar: 'أكيد إن شاء الله، حد من التيم بيتواصل معاج الصبح من الساعة 9:30 💕', en: 'Of course dear, someone from our team will message you here in the morning from 9:30 AM 💕' };

/** Audit 11 Dec: staff messages only 10 AM–11 PM Dubai (4:26 AM and 12:01 AM alerts reached Marsha). */
export function staffQuiet(now = new Date()): boolean {
  const h = new Date(now.getTime() + 4 * 3600_000).getUTCHours();
  return h < 10 || h >= 23;
}
async function ensureNightBriefs(): Promise<void> {
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_night_briefs (id BIGSERIAL PRIMARY KEY, text TEXT NOT NULL, title TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), sent_at TIMESTAMPTZ)`);
}
/** A customer alert for Marsha: now in her hours, else held and sent at 10 AM by sweepNightBriefs. */
export async function briefMarsha(text: string, title: string, now = new Date()): Promise<boolean> {
  if (staffQuiet(now)) return holdNightBrief(text, title);
  return (await import('./sheikha.js')).sendBrief(text, title, { now: true });
}
/** Hold a brief for Marsha until her hours start (used by briefMarsha and by sendBrief at night). */
export async function holdNightBrief(text: string, title: string): Promise<boolean> {
  await ensureNightBriefs().catch(() => {});
  const held = await pool.query(`INSERT INTO ai_night_briefs (text, title) VALUES ($1, $2)`, [text.slice(0, 1500), title]).catch(() => null);
  return Boolean(held?.rowCount);
}
/** Sweep: the alerts held overnight go to Marsha once her hours start (each once). */
export async function sweepNightBriefs(now = new Date()): Promise<number> {
  if (staffQuiet(now)) return 0;
  await ensureNightBriefs().catch(() => {});
  const r = await pool.query<{ id: string; text: string; title: string }>(`SELECT id::text, text, title FROM ai_night_briefs WHERE sent_at IS NULL AND created_at > now() - interval '2 days' ORDER BY id LIMIT 10`).catch(() => ({ rows: [] as { id: string; text: string; title: string }[] }));
  let n = 0;
  for (const b of r.rows) {
    const claim = await pool.query(`UPDATE ai_night_briefs SET sent_at = now() WHERE id = $1 AND sent_at IS NULL`, [b.id]).catch(() => ({ rowCount: 0 }));
    if (!claim.rowCount) continue;
    if (await (await import('./sheikha.js')).sendBrief(b.text, b.title, { now: true }).catch(() => false)) n++;
    // Review 12 Dec (finding 40): a failed send is tried again by the next sweep, never lost.
    else await pool.query(`UPDATE ai_night_briefs SET sent_at = NULL WHERE id = $1`, [b.id]).catch(() => {});
  }
  return n;
}
/**
 * Owner, 8 Dec: a customer who asks for a person gets «خلال دقايق بيتواصل معاج حد من التيم» (no apology, no
 * «I'm an AI»), and Marsha (when she is working) or Sheem is told straight away to message her.
 */
/**
 * Owner, 9 Dec (Afra +971 50 130 8866: «Can I speak to a person not AI chatbot», then «موضوع ال AI يخوفني»):
 * a customer who asked for a person never gets Sheikha again in that chat (14 days). Each new message
 * of hers goes to the team instead (Marsha in her hours, else Sheem), at most every 20 minutes.
 */
/** Who the customer is, for a team alert: booking name + package/date when she booked, else her WhatsApp name. */
async function customerLabel(phone: string, waName: string | null): Promise<{ ar: string; en: string }> {
  const b = await pool.query<{ n: string | null; d: string | null; booked: boolean }>(
    `SELECT c.name n, to_char(e.event_date, 'DD Mon') d, (e.id IS NOT NULL) booked
       FROM customers c LEFT JOIN LATERAL (SELECT ev.id, ev.event_date FROM events ev JOIN orders o ON o.id = ev.order_id
            WHERE ev.customer_id = c.id AND ev.cancelled_at IS NULL AND o.status IN ('paid','partially_refunded') ORDER BY ev.event_date DESC LIMIT 1) e ON true
      WHERE right(regexp_replace(c.phone,'\\D','','g'),9) = right($1,9) ORDER BY e.event_date DESC NULLS LAST LIMIT 1`, [phone]).catch(() => ({ rows: [] as { n: string | null; d: string | null; booked: boolean }[] }));
  const r = b.rows[0];
  const { customerFirstName } = await import('../util/customerName.js');
  const name = r?.n || customerFirstName(waName) || '';
  if (r?.booked) return { ar: `${name} (حاجزة${r.d ? `، حفلتها ${r.d}` : ''})`, en: `${name} (booked${r.d ? `, party ${r.d}` : ''})` };
  return { ar: name ? `${name} (ما حجزت)` : 'كستمر (ما حجزت)', en: name ? `${name} (not booked)` : 'A customer (not booked)' };
}

async function ensureHumanOnly(): Promise<void> {
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_human_only (phone9 TEXT PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), last_alert_at TIMESTAMPTZ)`);
}
async function humanOnlyChat(msg: InboundMessage, id: string | number): Promise<boolean> {
  await ensureHumanOnly().catch(() => {});
  const p9 = tail9(msg.phone);
  const r = await pool.query<{ alert: boolean; first?: boolean }>(`SELECT (last_alert_at IS NULL OR last_alert_at < now() - interval '20 minutes') alert, (last_alert_at IS NULL) first FROM ai_human_only
      WHERE phone9 = $1 AND created_at > now() - interval '14 days'`, [p9]).catch(() => ({ rows: [] as { alert: boolean; first?: boolean }[] }));
  if (!r.rows[0]) {
    // She asked for a person before this rule (or the flag was missed): her own earlier messages decide.
    const past = await pool.query<{ b: string }>(`SELECT body b FROM whatsapp_messages WHERE right(phone,9) = $1 AND direction = 'in'
        AND created_at > now() - interval '14 days' AND wa_message_id IS DISTINCT FROM $2 ORDER BY created_at DESC LIMIT 60`, [p9, msg.messageId]).catch(() => ({ rows: [] as { b: string }[] }));
    if (!past.rows.some((x) => wantsPerson(x.b ?? '') || REFUND_RE.test(x.b ?? ''))) return false;
    await pool.query(`INSERT INTO ai_human_only (phone9) VALUES ($1) ON CONFLICT DO NOTHING`, [p9]).catch(() => {});
    r.rows.push({ alert: true });
  } else {
    r.rows[0].alert = r.rows[0].first === true; // audit 11 Dec: a refund row (never alerted yet) still tells Marsha once
    // Sweep 12 Dec (…2011: «Dubai» after Sheikha's own follow-up sat 20h+ with no answer): when OUR last message in the
    // chat came from Sheikha (not the team) after the chat went to the team, her answer to it is new work for the team:
    // tell Marsha again (at most once per 20 minutes), never swallow it silently.
    if (!r.rows[0].alert) {
      const agentLast = await pool.query<{ by: string | null; t: Date }>(`SELECT o.sent_by by, o.created_at t FROM whatsapp_messages o WHERE right(o.phone,9) = $1 AND o.direction = 'out'
          AND btrim(COALESCE(o.body,'')) NOT IN ('', '[photo]') ORDER BY o.created_at DESC LIMIT 1`, [p9]).catch(() => ({ rows: [] as { by: string | null; t: Date }[] }));
      const flag = await pool.query<{ since: Date; due: boolean }>(`SELECT created_at since, (last_alert_at IS NULL OR last_alert_at < now() - interval '20 minutes') due FROM ai_human_only WHERE phone9 = $1`, [p9])
        .catch(() => ({ rows: [] as { since: Date; due: boolean }[] }));
      const last = agentLast.rows[0], f = flag.rows[0];
      if (last && f && last.by === 'agent' && new Date(last.t) > new Date(f.since) && f.due) r.rows[0].alert = true;
    }
  }
  // Owner, 10 Dec («يقول لمارشا بس أول مرة وخلاص، عقب ما يخصه فيها إلا لو قلت لها»): Marsha is told once, the first
  // time; her later messages raise no alert (the team sees the chat).
  await pool.query(`UPDATE ai_customer_replies SET status='human_only' WHERE id=$1`, [id]).catch(() => {});
  if (r.rows[0].alert) {
    await pool.query(`UPDATE ai_human_only SET last_alert_at = now() WHERE phone9 = $1`, [p9]).catch(() => {});
    const { tapNumber } = await import('./sheikha.js');
    const said = String(msg.text ?? '').replace(/\s+/g, ' ').slice(0, 200);
    const marshaOn = (await marshaAway().catch(() => 'night')) === 'always';
    // Owner, 10 Dec («تقول منو الكستمر وليش»): say who she is and why the team has her (refund or a person), with her own words.
    const who = await customerLabel(msg.phone, msg.name);
    const why = await pool.query<{ b: string }>(`SELECT body b FROM whatsapp_messages WHERE right(phone,9) = $1 AND direction = 'in'
        AND created_at > now() - interval '14 days' ORDER BY created_at LIMIT 80`, [p9]).catch(() => ({ rows: [] as { b: string }[] }));
    const refundMsg = why.rows.find((x) => REFUND_RE.test(x.b ?? ''))?.b;
    const humanMsg = why.rows.find((x) => wantsPerson(x.b ?? ''))?.b;
    const cut = (x: string) => x.replace(/\s+/g, ' ').slice(0, 120);
    const whyAr = refundMsg ? `طلبت ريفند: «${cut(refundMsg)}»` : humanMsg ? `طلبت تكلم شخص مب AI: «${cut(humanMsg)}»` : 'التيم ماسكها';
    const whyEn = refundMsg ? `she asked for a refund: «${cut(refundMsg)}»` : humanMsg ? `she asked for a person, not AI: «${cut(humanMsg)}»` : 'the team handles her';
    void marshaOn; void whyAr;
    await briefMarsha(`📞 ${who.en} wrote, please answer her\n🔸 ${tapNumber(msg.phone)}\n🔸 Why the team: ${whyEn}\n🔸 She wrote: «${said}»`, 'Customer wants a person 📞').catch(() => false);
  }
  return true;
}

async function humanFastReply(msg: InboundMessage, id: string | number): Promise<boolean> {
  if (!wantsPerson(msg.text ?? '')) return false;
  await ensureHumanOnly().catch(() => {});
  const already = ((await pool.query(`SELECT 1 FROM ai_human_only WHERE phone9 = $1 AND created_at > now() - interval '14 days'`, [tail9(msg.phone)]).catch(() => ({ rowCount: 0 }))).rowCount ?? 0) > 0;
  await pool.query(`INSERT INTO ai_human_only (phone9, last_alert_at) VALUES ($1, now()) ON CONFLICT (phone9) DO UPDATE SET created_at = now(), last_alert_at = now()`, [tail9(msg.phone)]).catch(() => {});
  const ar = /[\u0621-\u064A]/.test(msg.text ?? '');
  const night = (await import('./customerQueue.js')).quietHours();
  const text = night ? (ar ? HUMAN_REPLY_NIGHT.ar : HUMAN_REPLY_NIGHT.en) : (ar ? HUMAN_REPLY.ar : HUMAN_REPLY.en);
  const { sendFrom0777 } = await import('../integrations/d360.js');
  const a = await sendFrom0777(msg.phone, text);
  if (a.ok) await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
    [msg.phone, a.messageId ?? `sheikha-${id}-human`, text]).catch(() => {});
  await pool.query(`UPDATE ai_customer_replies SET reply=$2, status=$3 WHERE id=$1`, [id, text, a.ok ? 'sent' : 'send_failed']).catch(() => {});
  const { tapNumber } = await import('./sheikha.js');
  const said = String(msg.text ?? '').replace(/\s+/g, ' ').slice(0, 160);
  if (already) return true; // owner, 10 Dec: Marsha is told only the first time
  const who = await customerLabel(msg.phone, msg.name);
  await briefMarsha(`📞 ${who.en} wants to talk to a person, please message her\n🔸 ${tapNumber(msg.phone)}\n🔸 She wrote: «${said}»`, 'Customer wants a person 📞').catch(() => false);
  return true;
}

/**
 * A «🔗 make her link» / «💳 check her payment» alert for this customer already went to Marsha in the last 30 minutes
 * (or waits in the night briefs). Review 11 Dec: the old check wrote '\D' inside a JS template, which reaches
 * Postgres as 'D', so it never matched a number written with spaces and Marsha got the same alert 2–3 times.
 */
export async function recentMarshaAlert(p9: string): Promise<boolean> {
  const tail = String(p9 ?? '').replace(/\D/g, '').slice(-9);
  if (tail.length < 9) return false;
  const sent = await pool.query(`SELECT 1 FROM whatsapp_messages WHERE direction = 'out' AND right(phone, 9) = '564500777'
      AND created_at > now() - interval '30 minutes' AND (body LIKE '🔗%' OR body LIKE '💳%') AND regexp_replace(body, '\\D', '', 'g') LIKE '%' || $1 || '%' LIMIT 1`, [tail]).catch(() => ({ rowCount: 0 }));
  if (sent.rowCount) return true;
  // At night the alert waits in ai_night_briefs (briefMarsha), so a held one counts too.
  const held = await pool.query(`SELECT 1 FROM ai_night_briefs WHERE sent_at IS NULL AND created_at > now() - interval '12 hours'
      AND (text LIKE '🔗%' OR text LIKE '💳%') AND regexp_replace(text, '\\D', '', 'g') LIKE '%' || $1 || '%' LIMIT 1`, [tail]).catch(() => ({ rowCount: 0 }));
  return !!held.rowCount;
}

/** Audit 11 Dec: «we received your payment» said on her word alone. */
export const PAID_CLAIM_RE = /وصل(نا|ني|تنا)?\s*(ال)?(دفع|مبلغ|فلوس)|(استلمنا|وصلتنا)\s*(ال)?(دفع|دفعة|مبلغ|فلوس)|(we('ve| have)?\s+)?received\s+(your|the)\s+payment|payment\s+(has\s+been\s+|is\s+|was\s+)?(received|confirmed)/i;
export const PAID_CHECK_LINE = { ar: 'بشيك على الدفع وأأكد لج 💕', en: 'Let me check the payment and I will confirm to you 💕' };
/** The line to send instead when the reply confirms a payment and no paid order of hers exists (last 3 days); else null. */
export async function paidClaimCheck(phone: string, reply: string, arabic: boolean): Promise<string | null> {
  if (!PAID_CLAIM_RE.test(reply)) return null;
  if (await recentPaymentFor(phone)) return null;
  return arabic ? PAID_CHECK_LINE.ar : PAID_CHECK_LINE.en;
}
/**
 * Review 12 Dec (findings 38, 53: …0020 paid through her own link, but her booking is on …0066, so Marsha got «She says
 * she paid» twice): a payment for this chat in the last 3 days, on her number or her second number, or an order paid
 * from a booking link we sent to this chat. Returns the order id, or null.
 */
export async function recentPaymentFor(phone: string): Promise<string | null> {
  const p9 = tail9(phone);
  const r = await pool.query<{ id: string }>(`SELECT o.id FROM orders o JOIN customers c ON c.id = o.customer_id
      WHERE o.status IN ('paid','partially_refunded') AND o.updated_at > now() - interval '3 days'
        AND (right(regexp_replace(COALESCE(c.phone,''),'\\D','','g'),9) = $1 OR right(regexp_replace(COALESCE(c.backup_phone,''),'\\D','','g'),9) = $1)
    UNION ALL
    SELECT o.id FROM manual_offers mo JOIN orders o ON o.id = mo.order_id
      WHERE o.status IN ('paid','partially_refunded') AND o.updated_at > now() - interval '3 days'
        AND EXISTS (SELECT 1 FROM whatsapp_messages w WHERE w.direction = 'out' AND right(regexp_replace(w.phone,'\\D','','g'),9) = $1
                      AND w.created_at > now() - interval '10 days' AND position(mo.token IN COALESCE(w.body,'')) > 0)
    LIMIT 1`, [p9]).catch(() => ({ rows: [] as { id: string }[] }));
  return r.rows[0]?.id ?? null;
}

/** «Shall I confirm / would you like to go ahead / تبين أأكد لج». */
export const CONFIRM_ASK = /(shall i (confirm|book|hold|lock)|would you like (me )?to (go ahead|confirm|book|proceed)|do you want (me )?to (confirm|book|go ahead)|would you like to confirm|ready to confirm|تبين? (أ|ا)?(أكد|اكد|احجز|أحجز|أثبت|اثبت)|نأكد لج|نأكد الحجز|حابة (تأكدين|نأكد|تحجزين)|أأكد لج)[^.!?؟\n]*[?؟]?/i;
export function dropConfirmAsk(text: string): string {
  const parts = String(text ?? '').split(/(?<=[.!?؟\n]|💕|🤍|🌸|✨)\s*/u);
  const kept = parts.filter((p) => !CONFIRM_ASK.test(p));
  const out = kept.join(' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return out || text;
}

const AGE_WORD = `(?:عمر\\S*|سن(?:ة|ه|ين|وات)?${NO_LETTER_AFTER})`;
// Review 12 Dec (finding 17): a comma / «،» / «;» also ends the clause, so «الباقة الذهبية بـ 3,499 درهم وتشمل التوصيل، كم عدد
// الأطفال تقريباً؟» loses only the kids question, never the price before it.
const KIDS_ASK = new RegExp(`[^.!?؟\\n💕🤍✨🎈🌸،,;]*(?:`
  + `${KAM_WORD}\\s+(?:عدد\\s+)?(?:ال)?(?:أطفال|اطفال|طفل|يهال|ياهل|بزارين|عيال)`
  + `|${NO_LETTER_BEFORE}عدد\\s+(?:ال)?(?:أطفال|اطفال|يهال)\\s+(?:تقريب|${KAM_WORD})`
  + `|${KAM_WORD}\\s+(?:\\S+\\s+){0,2}(?:ال)?${AGE_WORD}`
  + `|${NO_LETTER_BEFORE}(?:شو|ايش|إيش|وش)\\s+(?:ال)?${AGE_WORD}`
  + '|(?:بنت|ولد)\\s+(?:ولا|أو|او)\\s+(?:ولد|بنت)|how\\s+old|boy\\s+or\\s+(?:a\\s+)?girl|girl\\s+or\\s+(?:a\\s+)?boy'
  + '|how\\s+many\\s+(?:kids|children|little\\s+ones)|(?:number|no\\.?)\\s+of\\s+(?:kids|children)'
  + ')[^.!?؟\\n]*[.!?؟]?', 'giu');
const ASKING = new RegExp(`[؟?]|${KAM_WORD}|how many|how old`, 'iu');

/** Owner, 8 Dec: never ask the number of kids, the age or boy/girl (packages are the same for any number). Drops that question from a reply. */
export function noKidsCount(text: string): string {
  // Review 11 Dec (…1337, a gender reveal): «نكتب على الخلفية «Boy or Girl?»» lost everything before the «?» and went
  // out as «» 💕». Words in «…» are what we print on the backdrop, not a question to her: they are kept as they are.
  const quotes: string[] = [];
  const held = String(text ?? '').replace(/«[^«»\n]{1,80}»/g, (q) => `\u0000${quotes.push(q) - 1}\u0000`);
  const out = held.replace(KIDS_ASK, (m) => (ASKING.test(m.replace(/\u0000\d+\u0000/g, '')) ? '' : m))
    .replace(/\s+و\s*$/u, '').replace(/\s*[،,;]\s*$/u, '').replace(/\s*[،,;][ \t]*\n/gu, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
    .replace(/\u0000(\d+)\u0000/g, (_m, i) => quotes[Number(i)] ?? '');
  // Audit 11 Dec: a reply that was ONLY the kids-count / age question comes back empty (the callers skip an
  // empty reply) — never sent as written, which broke the owner's 8 Dec rule.
  return out;
}

/**
 * Owner rule (audit 11 Dec): no question about the child's age in a message to a customer.
 * Review 12 Dec: «age» only as a whole word (package / message / image / village / page stay intact), and a sentence
 * that asks the age («ممكن ترسلين عمر الطفل؟», «عمره كم؟», "How old will he be?", "What is Helal's age?") is dropped
 * whole, never left half-cut. A message that was only the age question comes back empty: the caller does not send it.
 */
const AGE_SENTENCE = new RegExp(
  `${NO_LETTER_BEFORE}و?(?:عمر|سن|أعمار|اعمار)\\S*\\s+(?:ال)?(?:طفل|بنت|ولد|أطفال|اطفال|ياهل|يهال|عيال|بيبي|مولود)`
  + `|${NO_LETTER_BEFORE}و?عمر(?:ه|ها|هم)\\s*(?:${KAM_WORD})`
  + `|\\bhow\\s+old\\b|\\bage\\b[^.!?؟\\n]*[?؟]|[?؟]?\\bwhat\\b[^.!?؟\\n]*\\bage\\b`, 'iu');
export function noAgeAsk(text: string): string {
  // A list of details («the child's name and age, and the address»): only the age goes.
  const t = String(text ?? '')
    .replace(/\s*و\s*عمر(ه|ها)(?=\s*[،,]|\s+و)/gu, '')
    .replace(/,?\s*(and\s+)?(the\s+|your\s+|their\s+)?(child's\s+|kid's\s+)?\bage\b(?=\s*(,|and\b))/giu, '');
  // A sentence that still asks the age goes whole.
  const kept = t.split(/(?<=[.!?؟\n])/u).filter((x) => !AGE_SENTENCE.test(x)).join('');
  return noKidsCount(kept.replace(/[ \t]{2,}/g, ' ').trim());
}

/** Review 12 Dec: one outbound filter for every text Sheikha or the team queue sends a customer on 0777. */
export function customerSafeText(text: string): string {
  return noKidsCount(noAgeAsk(String(text ?? '')));
}

/** Sweep 12 Dec (1096 went out as «» 💕 …»): a reply never starts with an orphan closing quote or bracket. */
export function tidyReplyStart(text: string): string {
  const t = String(text ?? '');
  const out = t.replace(/^\s*(?:[»”’)\]]+[\s💕🤍✨🌸.,،:]*)+/u, '').trimStart();
  return out === t.trimStart() ? t : out;
}

/** Owner, 8 Dec: no English filler words inside an Arabic reply. */
export function arabicOnly(text: string): string {
  if (!/[\u0621-\u064A]/.test(text)) return text;
  return text
    .replace(/(^|[\s،,])(noted|ok|okay|sure)(?=$|[\s،,.!💕🤍])/gi, '$1تمام')
    .replace(/(^|[\s،,])(thank you|thanks)(?=$|[\s،,.!💕🤍])/gi, '$1شكراً')
    .replace(/تمام[،,]?\s+تمام/g, 'تمام');
}

/** Owner, 8 Dec (Afra got «Sunday 14th December»; the 14th is a Monday): the real weekdays, never from memory. */
export function calendarLine(now = new Date(Date.now() + 4 * 3600 * 1000)): string {
  const days: string[] = [];
  for (let i = 0; i < 45; i++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + i));
    days.push(d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }));
  }
  return `CALENDAR (Dubai; take every weekday from here, never guess): today ${days[0]}; ${days.slice(1).join(', ')}.`;
}

/** Owner, 8 Dec («اسألها أي من الثيمات تبا صورهم وتطرش لها»): theme names as customers write them → library key. */
// Review 12 Dec (findings 5, 14, 41): Arabic names match as whole words only (an optional ال / و / ب / بال in front), so
// «الساعه 4» is not Frozen, «المناسبات» is not Spa, «جميرا بيتش» is not Princess Peach. Bare «باو» is gone (Paw Patrol
// needs «باو باترول»), and words that are also everyday words (space, moon, بيتش) count only with «ثيم / theme» nearby.
const AR_W = (...w: string[]) => `(?<![\\p{L}\\p{M}])(?:ال|و|ب|بال|وال|لل)?(?<w>${w.join('|')})(?![\\p{L}\\p{M}])`;
/** The Arabic name of each theme (its first alias), for «ثيم …» lines. */
const THEME_AR_NAME: Record<string, string> = {};
const TA = (ar: string[], en: string, key: string): [RegExp, string] => {
  if (ar[0]) THEME_AR_NAME[key] ??= ar[0].split('(?')[0]!.replace(/[?\\]/g, '').replace(/\s+/g, ' ').trim();
  return [new RegExp([ar.length ? AR_W(...ar) : '', en].filter(Boolean).join('|'), 'iu'), key];
};
const THEME_ALIASES: Array<[RegExp, string]> = [
  TA(['باليرينا', 'بالرينا'], 'ballerina', 'Ballerina'), TA(['مينيونز', 'منيونز'], 'minions?', 'Minions'),
  TA(['بولو(?!\\s*(?:بير|بيير))'], 'polo(?!\\s*bears?)', 'Polo'),
  TA(['باور ?باف'], 'power ?puff', 'Power puff girls'), TA(['ميكي'], 'mickey', 'Retro Mickey'), TA(['سبا'], '\\bspa\\b', 'Spa party'),
  TA(['باربي'], 'barbie', 'barbie'), TA(['فيونكة', 'فيونكه'], '\\bbow\\b', 'bow'), TA(['فراشة', 'فراشه', 'فراشات'], 'butterfl', 'butterfly'),
  TA(['كرنفال', 'كارنفال'], 'carn[ai]val', 'carnival'), TA(['كارز', 'سيارات'], '\\bcars\\b', 'cars'), TA(['كوكوميلون', 'كوكو ميلون'], 'cocomelon', 'cocomelon'),
  TA(['ديناصور', 'ديناصورات'], '\\bdino', 'dinosaur'), TA(['اميرات', 'أميرات'], 'princess(?! peach)', 'disney princess'), TA(['جنية', 'جنيه'], 'fairy', 'fairy'),
  TA(['فروزن', 'فروزين', 'السا', 'إلسا'], 'frozen|\\belsa\\b', 'frozen'), TA(['جابي', 'قابي'], 'gabby', "gabby's doll house"), TA(['هالوين'], 'halloween', 'halloween'),
  TA(['هيلو ?كيتي', 'هلو ?كيتي'], 'hello ?kitty', 'hello kitty'), TA(['خيول', 'خيل', 'حصان'], 'horse', 'horses'), TA(['جنقل', 'جنجل', 'غابة', 'غابه', 'سفاري'], 'jungle|safari', 'jungle'),
  TA(['كيبوب', 'كي بوب'], 'k-?pop', 'kpop demon hunter'), TA(['حورية', 'حوريه', 'ميرميد', 'مرميد', 'آريل', 'اريل'], 'mermaid|ariel', 'mermaid'),
  TA([], '\\bmoon\\b', 'moon'), TA(['باو باترول'], 'paw ?patrol', 'paw patrol'), TA(['برنسيس بيتش', 'برنسس بيتش', 'بيتش'], 'princess peach|\\bpeach\\b', 'princess peach'),
  TA(['سنو ?وايت', 'بياض الثلج'], 'snow ?white', 'snow white'), TA(['فضاء'], '\\bspace\\b', 'space'), TA(['سبايدر', 'سبايدر ?مان'], 'spider', 'spider man'),
  TA(['ستيتش', 'ستتش', 'ليلو'], 'stitch|lilo', 'stitch and lilo'), TA(['فراولة', 'فراوله'], 'strawberr', 'strawberry'), TA(['ماريو'], 'mario', 'super mario'),
  TA(['تيدي', 'دبدوب'], 'teddy', 'teddy bear'), TA(['توي ستوري'], 'toy ?story', 'toy story'), TA(['يونيكورن', 'يونكورن'], 'unicorn', 'unicorn'), TA(['موانا', 'موانه'], 'moana', 'moana'),
  // Owner's theme «Pearl» (themes g2): «لولو» is Pearl, never Lilo («ليلو»). No library photos yet.
  TA(['لولو', 'الولو', 'لولوة', 'لؤلؤ', 'لؤلؤة'], '\\bpearls?\\b', 'Pearl'),
];
/** Everyday words that name a theme only when «ثيم / theme» is said too. */
const THEME_WORD_NEEDED = new Set(['moon', 'space', 'princess peach']);
const THEME_WORD_RE = /ثيم|سيم|theme/i;
/** Themes on our list that have no photos yet (owner, 8 Dec: Moana): spotted so a question about them isn't answered with the package cards. */
const OTHER_THEME_RE = /موانا|موانه|moana|سندريلا|سندريلّا|cinderella|سينامون|cinnamon|فانسي|fancy ?nancy|فلامنجو|فلامينغو|flamingo|ماشا|masha|انجل|angel|سبايدر|كوكوميلون|ليلو|كيتي/i;
/** Review 10 Dec: «بدون فروزن», «مو باربي», «no unicorn»: a theme right after a negation is not the one she wants. */
// Review 12 Dec (finding 41: «بدون حوريه البحر» got mermaid photos again): «ما ابي / مابي / not / don't want» negate too.
const THEME_NEGATION_BEFORE = /(^|[\s،,.!])(بدون|مو|مب|غير|ما ?(ابي|أبي|ابا|أبا|ابغى|أبغى|بغيت)|مابي|مابا|without|no|not|don'?t want)\s+(ال|the\s+)?$/iu;
export function themesNamedIn(text: string): string[] {
  const t = String(text ?? '');
  const named = THEME_ALIASES.filter(([re, k]) => (!THEME_WORD_NEEDED.has(k) || THEME_WORD_RE.test(t)) && [...t.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`))]
    .some((m) => !THEME_NEGATION_BEFORE.test(t.slice(0, m.index ?? 0) + ((m[0] ?? '').match(/^\s*/)?.[0] ?? ''))));
  return [...new Set(named.map(([, k]) => k))].slice(0, 2);
}
/** Owner, 8 Dec (Mariot): a photo they SENT («[photo]») is not a request for photos. */
export function asksForPhotos(text: string): boolean {
  return PHOTO_Q.test(String(text ?? '').replace(/\[(photo|image|video|sticker|document)[^\]]*\]/gi, ' ').replace(PHOTO_NOT_Q, ' '));
}
/** Review 10 Dec: a photo booth / photographer / photo shoot is a service she asks about, not a request for our photos. */
const PHOTO_NOT_Q = /photo ?booths?|photographers?|photo ?shoots?|فوتو ?بوث|(ال)?مصور(ة|ه|ين)?/gi;
const PHOTO_Q = /(^|[\s،,])(ال)?(صور|صوره|صورة|صورهم|صورها)(?=$|[\s،,.!?؟])|\b(photos?|pictures?|pics)\b/i;
export const ASK_WHICH_THEME_AR = 'أكيد يا قلبي 💕 أي ثيم حابة تشوفين صوره؟ قولي لي وأطرش لج صوره على طول';
const ASK_WHICH_THEME_EN = 'Of course dear 💕 Which theme would you like to see? Tell me and I will send you its photos right away';
/** Review 12 Dec (finding 6): «صور ثيم فروزن؟» / "pictures please": a short photo request with no other question in it. */
export function isBarePhotoAsk(text: string): boolean {
  const t = String(text ?? '').trim();
  if (t.split(/\s+/).filter(Boolean).length > 8) return false;
  if (/[.!?؟]\s*\S/.test(t.replace(/[.!?؟]+\s*$/, ''))) return false; // a second sentence
  return !new RegExp(`price|how much|cost|\\brates?\\b|availab|do you have (?!(any )?(photos?|pictures?|pics))|mascot|character|costume|performer|video|${KAM_WORD}|بكم|سعر|اسعار|أسعار|متوفر|(عندكم|عندج)\\s+(?!(ال)?صور)|شخصي|ماسكوت|فيديو`, 'iu').test(t);
}
async function themePhotosFastReply(msg: InboundMessage, id: string | number): Promise<boolean> {
  const text = msg.text ?? '';
  if (/باق|بكج|package/i.test(text)) return false;
  let named = themesNamedIn(text);
  const asked = asksForPhotos(text);
  const p9 = tail9(msg.phone);
  // Review 12 Dec (finding 6: «Do you have a Woody / Buzz mascot… share pictures and your prices» got Toy Story decor
  // photos only): the fixed photos reply is for a bare photo request; a message that also asks something else (a price,
  // availability, a mascot or character) goes to the full answer, which answers first and sends the photos after.
  if (asked && !isBarePhotoAsk(text)) return false;
  // Review 12 Dec (finding 14): a customer who already booked (her theme may be new or custom) never gets library
  // photos guessed from her earlier messages.
  if (asked && !named.length && await hasUpcomingBooking(msg.phone).catch(() => true)) return false;
  // Owner, 10 Dec («قالت أبا باليرينا، وردت تسألها أي ثيم»): «عندج صور؟» right after she named a theme is about THAT theme.
  if (asked && !named.length) {
    const prev = await pool.query<{ b: string }>(`SELECT body b FROM whatsapp_messages WHERE right(regexp_replace(phone,'\\D','','g'),9) = $1 AND direction = 'in'
        AND created_at > now() - interval '30 minutes' AND wa_message_id IS DISTINCT FROM $2 ORDER BY created_at DESC LIMIT 4`, [p9, msg.messageId]).catch(() => ({ rows: [] as { b: string }[] }));
    for (const r of prev.rows) { const t = themesNamedIn(r.b ?? ''); if (t.length) { named = t; break; } }
  }
  const ctx = await pool.query<{ askedwhich: boolean; ar: boolean }>(`SELECT
      EXISTS (SELECT 1 FROM whatsapp_messages x WHERE right(regexp_replace(x.phone,'\\D','','g'),9) = $1 AND x.direction = 'out' AND x.created_at > now() - interval '24 hours'
        AND (x.body LIKE '%أي ثيم حابة تشوفين صوره%' OR x.body LIKE '%Which theme would you like to see%')) askedwhich,
      EXISTS (SELECT 1 FROM whatsapp_messages x WHERE right(regexp_replace(x.phone,'\\D','','g'),9) = $1 AND x.direction = 'in' AND x.created_at > now() - interval '1 day' AND x.body ~ '[\\u0621-\\u064A]') ar`, [p9])
    .catch(() => ({ rows: [] as { askedwhich: boolean; ar: boolean }[] }));
  const c = ctx.rows[0];
  if (!c) return false;
  // Owner, 8 Dec (a caterer, 8 Dec): an event / company chat about food stations is not a theme question.
  const { NON_KIDS_RE } = await import('./campaigns.js');
  const biz = await pool.query(`SELECT 1 FROM whatsapp_messages x WHERE right(regexp_replace(x.phone,'\\D','','g'),9) = $1 AND x.created_at > now() - interval '14 days'
      AND ((x.direction = 'in' AND x.body ~* '${NON_KIDS_RE}|${BUSINESS_EXTRA_RE}|${EVENT_CHAT_EXTRA_RE}') OR x.body ~* '(station|quotation|catering|branding|كوتيشن|عرض سعر|ستيشن)') LIMIT 1`, [p9]).catch(() => ({ rowCount: 0 }));
  if (biz.rowCount) return false;
  // Photos asked with no theme, or a theme named right after we asked which one.
  if (!(asked || (c.askedwhich && named.length && text.split(/\s+/).length <= 8))) return false;
  const ar = c.ar || /[\u0621-\u064A]/.test(text);
  const { sendFrom0777, sendImage0777 } = await import('../integrations/d360.js');
  const log = async (mid: string | undefined, body: string, tag: string) => pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
    [msg.phone, mid ?? `sheikha-${id}-${tag}`, body]).catch(() => {});
  const all = named.flatMap((k) => themePhotoUrls(k, named.length > 1 ? 3 : 4));
  // Review 12 Dec (finding 41: the same 4 mermaid photos twice in 5 minutes): a photo she got in the last 24 hours is not sent again.
  const sentBefore = new Set(all.length ? (await pool.query<{ url: string }>(`SELECT m.url FROM wa_out_media m JOIN whatsapp_messages w ON w.wa_message_id = m.wa_message_id
      WHERE right(regexp_replace(w.phone,'\\D','','g'),9) = $1 AND m.created_at > now() - interval '24 hours' AND m.url = ANY($2)`, [p9, all]).catch(() => ({ rows: [] as { url: string }[] }))).rows.map((x) => x.url) : []);
  const urls = all.filter((u) => !sentBefore.has(u));
  // A theme she named that has no photos left to send (none in the library, like Pearl, or all already sent): the full answer.
  if (named.length && !urls.length) return false;
  if (!urls.length) {
    if (c.askedwhich) return false; // already asked: the normal answer (or the team) takes it from here
    const q = ar ? ASK_WHICH_THEME_AR : ASK_WHICH_THEME_EN;
    const a = await sendFrom0777(msg.phone, q);
    if (a.ok) await log(a.messageId, q, 'askwhich');
    await pool.query(`UPDATE ai_customer_replies SET reply=$2, status=$3 WHERE id=$1`, [id, q, a.ok ? 'sent' : 'send_failed']);
    return true;
  }
  const shot: Array<string | undefined> = [];
  for (const u of urls) {
    const im = await sendImage0777(msg.phone, u).catch(() => ({ ok: false } as { ok: boolean; messageId?: string }));
    if (im.ok) { await log(im.messageId, '[photo]', u.slice(-16)); shot.push(im.messageId); }
  }
  await waitPhotos(shot);
  // A design (owner, 8 Dec: Moana) is not a past party: say it is how the setup will look.
  const design = urls.every(isDesignPhoto);
  const line = design
    ? (ar ? 'هذا تصميم الثيم حبيبتي 💕 كذا بيكون الترتيب، ونكتب عليه اسم طفلج. وإذا حابة تشوفين ثيم ثاني قولي لي 🤍'
      : 'This is our design for this theme dear 💕 This is how the setup will look, with your child\'s name on it. If you want to see another theme, just tell me 🤍')
    : ar ? 'هذي من حفلاتنا بنفس الثيم حبيبتي 💕 وإذا حابة تشوفين ثيم ثاني قولي لي 🤍'
    : 'These are from our parties with this theme dear 💕 If you want to see another theme, just tell me 🤍';
  const a = await sendFrom0777(msg.phone, line);
  if (a.ok) await log(a.messageId, line, 'themeline');
  await pool.query(`UPDATE ai_customer_replies SET reply=$2, status=$3 WHERE id=$1`, [id, line, a.ok ? 'sent' : 'send_failed']);
  return true;
}

/** Owner, 8 Dec (Akbota sent her map link, no reply came): a booked customer's location gets a thank-you, no AI. */
const LOCATION_RE = /📍\s*Location pin|https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|maps\.google\.[a-z.]+|www\.google\.[a-z.]+\/maps)\S*/i;
export function isLocationOnly(text: string): boolean {
  const t = String(text ?? '');
  if (!LOCATION_RE.test(t)) return false;
  const rest = t.replace(/📍\s*Location pin:?/gi, ' ').replace(/https?:\/\/\S+/g, ' ').trim();
  if (/[?؟]/.test(rest)) return false;
  return rest.split(/\s+/).filter(Boolean).length <= 8;
}
async function locationFastReply(msg: InboundMessage, id: string | number): Promise<boolean> {
  if (!isLocationOnly(msg.text ?? '')) return false;
  const e = await upcomingEvent(msg.phone);
  if (!e) return false;
  const r = await pool.query<{ ar: boolean }>(`SELECT EXISTS (SELECT 1 FROM whatsapp_messages x WHERE right(regexp_replace(x.phone,'\\D','','g'),9) = $1 AND x.direction = 'in'
      AND x.created_at > now() - interval '3 days' AND x.body ~ '[\\u0621-\\u064A]') ar`, [tail9(msg.phone)]).catch(() => ({ rows: [{ ar: false }] }));
  const ar = Boolean(r.rows[0]?.ar);
  const text = ar ? 'شكراً حبيبتي 💕 وصلنا اللوكيشن وحفظناه للتيم. وإذا حابة أي شي ثاني خبريني'
    : 'Thank you dear 💕 We received the location and saved it for the team. If you need anything else, just let me know';
  const { sendFrom0777 } = await import('../integrations/d360.js');
  const a = await sendFrom0777(msg.phone, text);
  if (a.ok) await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
    [msg.phone, a.messageId ?? `sheikha-${id}-loc`, text]).catch(() => {});
  await pool.query(`UPDATE ai_customer_replies SET reply=$2, status=$3 WHERE id=$1`, [id, text, a.ok ? 'sent' : 'send_failed']);
  return true;
}

/** Owner, 8 Dec («لا تطرش فقرة وايد طويل… تطرش مسج بعدين مسج ثاني»): split at blank lines into short messages. */
export function splitForWhatsApp(text: string, max = 280): string[] {
  const t = String(text ?? '').trim();
  if (t.length <= max + 60) return [t];
  let paras = t.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
  if (paras.length < 2) paras = t.split(/\n/).map((x) => x.trim()).filter(Boolean);
  if (paras.length < 2) return [t];
  const out: string[] = [];
  for (const p of paras) {
    const last = out[out.length - 1];
    if (last !== undefined && last.length + p.length + 2 <= max) out[out.length - 1] = `${last}\n\n${p}`;
    else out.push(p);
  }
  // At most 4 messages: the rest joins the last one.
  return out.length > 4 ? [...out.slice(0, 3), out.slice(3).join('\n\n')] : out;
}

/** Owner, 8 Dec: a food station for an event: kiosk price ÷ 40 × guests (never below the kiosk price), +1,000 if customised. */
export function stationPriceAed(kioskAed: number, guests: number, customised = false): number {
  const base = Math.max(kioskAed, Math.round((kioskAed / 40) * Math.max(0, guests)));
  return base + (customised ? 1000 : 0);
}
/** Owner, 8 Dec: the booth kiosk adds AED 2,000 instead of the customised 1,000. */
export function boothStationPriceAed(kioskAed: number, guests: number): number {
  return stationPriceAed(kioskAed, guests) + 2000;
}

/**
 * Owner, 8 Dec («يوم تطرش أول شي الصور وبعدين تقول لها»): a photo can land after a text sent right
 * behind it. Wait until WhatsApp reports every photo sent (at most 15 s) before the next text.
 */
export async function waitPhotos(ids: Array<string | undefined>): Promise<void> {
  const real = ids.filter((x): x is string => Boolean(x));
  if (!real.length) return;
  await new Promise((ok) => setTimeout(ok, 2500));
  for (let i = 0; i < 12; i++) {
    const r = await pool.query<{ n: number }>(`SELECT count(*)::int n FROM whatsapp_messages WHERE wa_message_id = ANY($1::text[]) AND delivery_status IS NOT NULL`, [real]).catch(() => ({ rows: [{ n: real.length }] }));
    if ((r.rows[0]?.n ?? 0) >= real.length) return;
    await new Promise((ok) => setTimeout(ok, 1000));
  }
}

/** Owner, 8 Dec: kids packages come with standard kiosks; upgrades are +1,000 (customised on the party theme) or +2,000 (booth) per kiosk. */
export function kioskUpgradeItems(u: unknown): Array<{ name: string; priceFils: number; qty: number }> {
  const x = (u ?? {}) as { customised?: unknown; booth?: unknown };
  const c = Math.max(0, Math.min(6, Math.floor(Number(x.customised) || 0)));
  const b = Math.max(0, Math.min(6, Math.floor(Number(x.booth) || 0)));
  return [
    ...(c ? [{ name: 'Kiosk upgrade: Cart Station (party theme)', priceFils: 100_000, qty: c }] : []),
    ...(b ? [{ name: 'Kiosk upgrade: Carnival Station', priceFils: 200_000, qty: b }] : []),
  ];
}

/** Called for every customer message that reached 0777. Never throws. */
/** Review 12 Dec: which of these photo URLs this chat already got from us in the last 24 hours. */
export async function sentInLast24h(phone: string, urls: string[]): Promise<Set<string>> {
  if (!urls.length) return new Set();
  const r = await pool.query<{ url: string }>(`SELECT m.url FROM wa_out_media m JOIN whatsapp_messages w ON w.wa_message_id = m.wa_message_id
      WHERE right(regexp_replace(w.phone,'\\D','','g'),9) = $1 AND m.created_at > now() - interval '24 hours' AND m.url = ANY($2)`, [tail9(phone), urls]).catch(() => ({ rows: [] as { url: string }[] }));
  return new Set(r.rows.map((x) => x.url));
}
/** Review 12 Dec (finding 15): her question for this answer: the message itself, or, when it has no letters at all
 * («.», an emoji, «[photo]»), every message she sent since our last reply. */
export async function burstQuestion(msg: InboundMessage): Promise<string> {
  const own = String(msg.text ?? '');
  if (/\p{L}/u.test(own.replace(/\[(photo|image|video|sticker|document|file|voice)[^\]]*\]/gi, ''))) return own;
  const p9 = tail9(msg.phone);
  const r = await pool.query<{ b: string }>(`SELECT body b FROM whatsapp_messages i WHERE right(regexp_replace(i.phone,'\\D','','g'),9) = $1 AND i.direction = 'in'
      AND i.created_at > now() - interval '30 minutes'
      AND i.created_at > COALESCE((SELECT max(o.created_at) FROM whatsapp_messages o WHERE right(regexp_replace(o.phone,'\\D','','g'),9) = $1 AND o.direction = 'out'
                                    AND btrim(COALESCE(o.body,'')) NOT IN ('', '[photo]')), '-infinity'::timestamptz)
      ORDER BY i.created_at, i.id LIMIT 8`, [p9]);
  const parts = r.rows.map((x) => String(x.b ?? '').trim()).filter(Boolean);
  return parts.length > 1 ? parts.join('\n') : own;
}
/** Owner, 12 Dec («مايستوي حفله نفس اليوم مانقدر»): a NEW party for today is declined at once, warmly, with another date. */
export const SAME_DAY_RE = /\b(today|tonight|this (evening|afternoon))\b|اليوم|الليلة|الليله|نفس اليوم|same[- ]day/i;
const PARTY_ASK_RE = /part(y|ies)|birth?day|berth?day|b-?day|حفل|ميلاد|\bbook|حجز|احجز|أحجز|نحجز|تسوون|نسوي|possible|ممكن|availab|متوفر|\bcan (you|we)\b|تقدرون/i;
const HOLD_LINE_RE = /let me (check|confirm|see)|get back to you|خليني (أ|ا)?(شوف|تأكد|اتأكد|أتأكد|شيك|أشيك|ارجع|أرجع)|بشيك|برد عليج|أرد عليج|ارد عليج|بتأكد/i;
export function isSameDayPartyAsk(customerText: string, reply: string, escalate: string): boolean {
  const t = String(customerText ?? '');
  if (!SAME_DAY_RE.test(t) || !PARTY_ASK_RE.test(t)) return false;
  // Only when Sheikha was about to hold her or escalate the same-day question itself.
  return SAME_DAY_RE.test(`${reply} ${escalate}`) && (String(escalate ?? '').trim() !== '' || HOLD_LINE_RE.test(String(reply ?? '')));
}
export function sameDayLine(arabic: boolean, birthday: boolean): string {
  return arabic
    ? `${birthday ? 'كل عام وأنتم بخير 🎂 ' : ''}للأسف ما نقدر نسوي حفلة في نفس اليوم حبيبتي، نحتاج نحجز من قبل 💕 إذا تحبين نرتب لج يوم ثاني؟`
    : `${birthday ? 'Happy birthday to your little one 🎂 ' : ''}Unfortunately we can't do a party on the same day dear, we need to book in advance 💕 Would you like another date?`;
}
async function hasBookingToday(phone: string): Promise<boolean> {
  const r = await pool.query(`SELECT 1 FROM events e JOIN customers c ON c.id = e.customer_id
      WHERE (right(regexp_replace(COALESCE(c.phone,''),'\\D','','g'),9) = $1 OR right(regexp_replace(COALESCE(c.backup_phone,''),'\\D','','g'),9) = $1)
        AND e.cancelled_at IS NULL AND e.event_date = (now() AT TIME ZONE 'Asia/Dubai')::date LIMIT 1`, [tail9(phone)]).catch(() => ({ rowCount: 1 }));
  return Boolean(r.rowCount);
}

export async function sheikhaCustomerInbound(msg: InboundMessage, opts: { late?: boolean; force?: boolean; resume?: boolean } = {}): Promise<void> {
  try {
    if (!msg.text?.trim()) return;
    // Owner, 8 Dec: a first message WhatsApp couldn't show us is an ad's «more info»: answer it like one.
    // Later in a chat we can't guess what it said, so Sheikha stays out (the team sees it on the phone).
    const { UNREADABLE_MSG, AD_ENQUIRY } = await import('../integrations/whatsapp.js');
    if (msg.text === UNREADABLE_MSG) {
      const before = await pool.query(`SELECT 1 FROM whatsapp_messages WHERE right(phone,9) = $1 AND direction = 'in' AND wa_message_id <> $2
          AND COALESCE(body,'') <> '' LIMIT 1`, [tail9(msg.phone), msg.messageId]).catch(() => ({ rowCount: 1 }));
      if (before.rowCount) return;
      msg = { ...msg, text: AD_ENQUIRY };
    }
    const mode = await customerMode();
    if (mode === 'off') return;
    // Owner, 8 Dec («ابغيها تكون شغالة طول الوقت… ترد على كل الكاستمر»): in 'away' mode Sheikha answers at
    // every hour, so there is no «Marsha is on, stay out» branch any more (marshaAway() is never «not away»).
    // A «لا» to a question we sent gets the short closing line (owner, 8 Dec).
    const declining = mode !== 'shadow' && !opts.late ? await declineBurst(msg.phone) : null;
    if (await isInternal(msg.phone)) return;
    await ensure();
    const claim = await pool.query(`INSERT INTO ai_customer_replies (phone, inbound_id, inbound, mode, status) VALUES ($1,$2,$3,$4,'thinking')
        ON CONFLICT (inbound_id) DO NOTHING RETURNING id`, [msg.phone, msg.messageId, msg.text.slice(0, 2000), mode]);
    const id = claim.rows[0]?.id;
    if (!id) return;
    // A person on the team replied to this customer from the phone in the last 6 hours: stay out.
    // Covering for Marsha: stay out only if she (or the team) is answering this chat right now (last 15 min; owner's test 7 Dec).
    const humanSql = `SELECT 1 FROM whatsapp_messages o WHERE right(o.phone,9) = $1 AND o.direction = 'out' AND o.sent_by = 'staff'
        AND ${AUTO_GREETING_SQL} AND o.created_at > now() - ($2 || ' minutes')::interval LIMIT 1`;
    const human = await pool.query(humanSql, [tail9(msg.phone), mode === 'away' ? '15' : '360']);
    const owned = await sheikhaOwns(msg.phone);
    // Audit 11 Dec: the paused-chat sweep (resume) skips only this pause; the checks right before sending still run.
    if (human.rowCount && mode !== 'shadow' && !opts.force && !opts.resume && !owned) { await pool.query(`UPDATE ai_customer_replies SET status='paused_human' WHERE id=$1`, [id]); return; }
    // Audit 8 Dec: a newer real message (not a reaction or an empty media row, and on this line) takes over.
    // Owner, 11 Dec (…4976): an unreadable row (often just an edit) is skipped later, so it never takes over: her cancel went unanswered.
    const newerSql = `SELECT 1 FROM whatsapp_messages n, (SELECT created_at, id FROM whatsapp_messages WHERE wa_message_id = $1 LIMIT 1) m
          WHERE right(n.phone,9) = $2 AND n.direction = 'in' AND COALESCE(n.line,'0777') = '0777' AND btrim(COALESCE(n.body,'')) <> ''
            AND n.body <> '[message WhatsApp could not show us: open it on the phone]'
            AND (n.created_at, n.id) > (m.created_at, m.id) LIMIT 1`;
    if ((mode === 'away' || declining) && !opts.late) {
      // Messages in a burst: wait a little and answer only the last one, seeing them all.
      await new Promise((ok) => setTimeout(ok, 20_000));
      const newer = await pool.query(newerSql, [msg.messageId, tail9(msg.phone)]).catch(() => ({ rowCount: 0 }));
      if (newer.rowCount) { await pool.query(`UPDATE ai_customer_replies SET status='merged_into_next' WHERE id=$1`, [id]); return; }
      // Audit 11 Dec (…2390: Marsha answered 12 s after the claim, the fast reply still sent cards 15 s later): the staff
      // check above ran before the wait, so look again before any fast reply goes.
      const humanAfter = await pool.query(humanSql, [tail9(msg.phone), mode === 'away' ? '15' : '360']).catch(() => ({ rowCount: 0 }));
      if (humanAfter.rowCount && mode !== 'shadow' && !opts.force && !owned) { await pool.query(`UPDATE ai_customer_replies SET status='paused_human' WHERE id=$1`, [id]); return; }
    }
    // Owner, 9 Dec: a customer with a booking is never told «نخدمكم في أفراحكم الياية»; her thanks needs no closing line.
    if (declining && await hasUpcomingBooking(msg.phone)) { await pool.query(`UPDATE ai_customer_replies SET status='no_reply_needed' WHERE id=$1`, [id]); return; }
    if (declining) {
      const texts = (await declineBurst(msg.phone)) ?? null;
      if (texts) {
        const close = declineCloseText(texts);
        const { sendFrom0777 } = await import('../integrations/d360.js');
        const a = await sendFrom0777(msg.phone, close);
        if (a.ok) await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
          [msg.phone, a.messageId ?? `sheikha-${id}-close`, close]).catch(() => {});
        await pool.query(`UPDATE ai_customer_replies SET reply=$2, status=$3 WHERE id=$1`, [id, close, a.ok ? 'sent' : 'send_failed']);
        return;
      }
    }
    // Owner, 9 Dec («لازم شيخة ما ترد على أي شيء في ريفند»): a refund message is never answered by Sheikha; the chat
    // goes to the team (it joins the «person only» chats, so the follow-ups without the word refund stay with them too).
    if (mode !== 'shadow' && REFUND_RE.test(msg.text ?? '')) {
      await ensureHumanOnly().catch(() => {});
      await pool.query(`INSERT INTO ai_human_only (phone9) VALUES ($1) ON CONFLICT (phone9) DO UPDATE SET created_at = now()`, [tail9(msg.phone)]).catch(() => {});
    }
    if (mode !== 'shadow' && await humanOnlyChat(msg, id)) return;
    if (mode !== 'shadow' && await humanFastReply(msg, id)) return;
    if (mode !== 'shadow' && await locationFastReply(msg, id)) return;
    if (mode !== 'shadow' && await backdropFastReply(msg, id)) return;
    if (mode !== 'shadow' && await themeOnlyFastReply(msg, id)) return;
    if (mode !== 'shadow' && await themePhotosFastReply(msg, id)) return;
    // Owner, 8 Dec: «أي حد يسأل عن باقات الأطفال أو باقات بشكل عام»: the 3 package cards, «هذي الباقات المتوفرة عندنا،
    // ونقدر نسويها على الثيم اللي تحبونه», then the theme list. Fixed, so it needs no AI (works even when the credit is out).
    if (mode !== 'shadow' && await catalogOrderFastReply(msg, id)) return;
    if (mode !== 'shadow' && await packagesFastReply(msg, id)) return;
    // A bare "ok", sticker or emoji needs no AI answer (audit 8 Dec: it spent a full top-model call).
    const { isAckOnly } = await import('./sheikhaWatch.js');
    // Owner, 9 Dec (+971 52 777 7397: «I can send you the package details in English» → «Yes» got nothing): a yes to
    // something we just offered or asked is an answer, not a thank-you.
    const ours = (await pool.query<{ b: string; recent: boolean }>(`SELECT body b, created_at > now() - interval '6 hours' recent FROM whatsapp_messages WHERE right(phone,9) = $1 AND direction = 'out' AND btrim(COALESCE(body,'')) NOT IN ('', '[photo]')
        AND COALESCE(body,'') NOT ILIKE 'أهلاً وسهلاً بكم في إيفنتانا%' ORDER BY created_at DESC LIMIT 1`, [tail9(msg.phone)]).catch(() => ({ rows: [] as { b: string; recent: boolean }[] }))).rows[0];
    const lastOurs = ours?.b ?? '';
    // Owner, 9 Dec (+971 50 777 4844: a photo + «مرحبا» got nothing): a greeting or a photo that opens a chat is
    // answered; only an «ok / thanks» after our own recent message needs no reply.
    const sentPhoto = await pool.query(`SELECT 1 FROM whatsapp_messages WHERE right(phone,9) = $1 AND direction = 'in' AND body LIKE '[photo]%' AND created_at > now() - interval '15 minutes' LIMIT 1`, [tail9(msg.phone)]).catch(() => ({ rowCount: 0 }));
    if (isAckOnly(msg.text) && ours?.recent && !sentPhoto.rowCount && !OFFER_RE.test(lastOurs)) { await pool.query(`UPDATE ai_customer_replies SET status='no_reply_needed' WHERE id=$1`, [id]); return; }

    // Review 12 Dec (finding 15: a photo, her price question, then «.»: the «.» was answered alone, in the wrong language):
    // a last message with no letters (punctuation, an emoji, a photo) is answered with her whole unanswered burst.
    const askText = await burstQuestion(msg).catch(() => msg.text ?? '');
    const think0 = think(msg.phone, `${askText}${await replyContext(msg.replyToId ?? null)}`, { cheap: mode === 'shadow', sell: mode === 'away' });
    const { who, photos, themes, food, catalog, themePhotos, card } = await think0;
    let { reply, escalate } = await think0;
    // Owner, 12 Dec: a new party for today is declined right away (never «let me check», never escalated).
    if (who === 'customer' && isSameDayPartyAsk(askText, reply, escalate) && !(await hasBookingToday(msg.phone))) {
      reply = sameDayLine(!(await readsEnglish(msg.phone, askText)), /birth|berth|b-?day|ميلاد/i.test(askText));
      escalate = '';
    }
    if ((await think0).aiFailed && mode !== 'shadow') {
      // Audit 8 Dec: the AI call failed: never drop the customer silently. But never flood Marsha either
      // (night review 9 Dec: ~11 handoffs in 3 hours): see aiOutageNotice.
      await pool.query(`UPDATE ai_customer_replies SET status='ai_failed' WHERE id=$1`, [id]);
      const notice = await aiOutageNotice(String(msg.phone), msg.text).catch(() => null);
      if (notice) await briefMarsha(notice, 'Customer needs you').catch(() => {});
      return;
    }
    if (who !== 'customer') {
      // A cheap shadow draft's guess never silences a customer for good.
      if (mode !== 'shadow') await rememberKind(msg.phone, who);
      await pool.query(`UPDATE ai_customer_replies SET status='not_customer', error=$2 WHERE id=$1`, [id, who]);
      return;
    }
    if (!reply && !escalate && !photos && !themes && !food && !catalog && !themePhotos.length && !card) { await pool.query(`UPDATE ai_customer_replies SET status='no_reply_needed' WHERE id=$1`, [id]); return; }
    if (mode === 'shadow') {
      await pool.query(`UPDATE ai_customer_replies SET reply=$2, escalation=$3, status='draft' WHERE id=$1`, [id, reply, escalate || null]);
      return;
    }
    // live
    // Audit 8 Dec: the team (or a newer message from her) may have come in while Sheikha was thinking: check again right before sending.
    const humanNow = await pool.query(`SELECT 1 FROM whatsapp_messages o WHERE right(o.phone,9) = $1 AND o.direction = 'out' AND o.sent_by = 'staff'
        AND ${AUTO_GREETING_SQL} AND o.created_at > now() - interval '3 minutes' LIMIT 1`, [tail9(msg.phone)]).catch(() => ({ rowCount: 0 }));
    if (humanNow.rowCount && !opts.force && !owned) { await pool.query(`UPDATE ai_customer_replies SET reply=$2, status='paused_human' WHERE id=$1`, [id, reply]); return; }
    const newerNow = await pool.query(newerSql, [msg.messageId, tail9(msg.phone)]).catch(() => ({ rowCount: 0 }));
    // Review 12 Dec (finding 43): a forced retry still never answers over a newer message from her.
    if (newerNow.rowCount) { await pool.query(`UPDATE ai_customer_replies SET reply=$2, status='merged_into_next' WHERE id=$1`, [id, reply]); return; }
    // Owner, 8 Dec (Akbota): never name a weekday that isn't her booking's day; hold it for the team instead.
    // Audit 11 Dec: checked BEFORE any photo, file or «من عيوني» goes, so a held reply never leaves a promise behind.
    const wrongDay = reply ? await (await import('./weekdayGuard.js')).weekdayMismatch(msg.phone, reply) : null;
    if (wrongDay) {
      await pool.query(`UPDATE ai_customer_replies SET reply=$2, status='held_wrong_day', error=$3 WHERE id=$1`, [id, reply, wrongDay]).catch(() => {});
      const sh = await import('./sheikha.js');
      await briefMarsha(`Sheikha held a reply to ${sh.tapNumber(String(msg.phone))}: the day is wrong (${wrongDay}). Please answer her.\nDraft: ${reply}`.slice(0, 900), 'Customer needs you').catch(() => {});
      return;
    }
    const { sendFrom0777 } = await import('../integrations/d360.js');
    let status = 'sent', error: string | null = null;
    // Owner's script (7 Dec): the 3 package cards first, then her theme list, then the reply.
    const r0 = await think0;
    const shot: Array<string | undefined> = [];
    const english = await readsEnglish(msg.phone, askText);
    // Review 12 Dec (finding 15): the package cards she already got today are not sent again.
    const cardsSent = r0.photos ? await sentInLast24h(msg.phone, english ? PACKAGE_PHOTOS_EN : PACKAGE_PHOTOS) : new Set<string>();
    if (r0.photos) for (const url of (english ? PACKAGE_PHOTOS_EN : PACKAGE_PHOTOS).filter((u) => !cardsSent.has(u))) {
      const { sendImage0777 } = await import('../integrations/d360.js');
      const im = await sendImage0777(msg.phone, url).catch(() => ({ ok: false } as { ok: boolean; messageId?: string }));
      if (im.ok) await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out','[photo]','agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
        [msg.phone, im.messageId ?? `sheikha-${id}-${url.slice(-10)}`]).catch(() => {});
      if (im.ok) shot.push(im.messageId);
    }
    for (const url of [...(r0.card && !r0.photos ? [cardFor(r0.card, english)] : []), ...r0.themePhotos]) {
      const { sendImage0777 } = await import('../integrations/d360.js');
      const im = await sendImage0777(msg.phone, url).catch(() => ({ ok: false } as { ok: boolean; messageId?: string }));
      if (im.ok) await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out','[photo]','agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
        [msg.phone, im.messageId ?? `sheikha-${id}-${url.slice(-12)}`]).catch(() => {});
      if (im.ok) shot.push(im.messageId);
    }
    await waitPhotos(shot);
    if (r0.catalog) {
      const { sendDocument0777 } = await import('../integrations/d360.js');
      const d = await sendDocument0777(msg.phone, FULL_CATALOG_URL, 'Eventana Catalogue.pdf');
      if (d.ok) await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out','[file] Eventana Catalogue.pdf','agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
        [msg.phone, d.messageId ?? `sheikha-${id}-catalog`]).catch(() => {});
    }
    if (r0.food && !r0.catalog) {
      const { sendDocument0777 } = await import('../integrations/d360.js');
      const d = await sendDocument0777(msg.phone, FOOD_CATALOG_URL, 'Eventana Food Kiosks.pdf');
      if (d.ok) await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out','[file] Eventana Food Kiosks.pdf','agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
        [msg.phone, d.messageId ?? `sheikha-${id}-food`]).catch(() => {});
    }
    // Audit 8 Dec: her language from her recent messages, not only the last («Barbie», «ok», a photo).
    // Audit 11 Dec: ONE language per answer (the cards used readsEnglish, the theme list and the ack another window):
    // the cards, the theme list, the ack and the fixed lines all follow readsEnglish.
    const arabic = !english;
    if (r0.themes) {
      const list = arabic ? THEME_LIST_AR : THEME_LIST_EN;
      const t = await sendFrom0777(msg.phone, list);
      if (t.ok) await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
        [msg.phone, t.messageId ?? `sheikha-${id}-themes`, list]).catch(() => {});
    }
    // Owner, 7 Dec («ما تسوي لنك على طول، ان شاء الله من عيوني تقول أول شي»): the link never comes cold —
    // first a warm «إن شاء الله، من عيوني», then the booking details and link.
    if (reply && r0.links.some((l) => reply.includes(l))) {
      const ack = arabic ? 'إن شاء الله، من عيوني 💕' : 'Of course dear, with pleasure 💕';
      const a = await sendFrom0777(msg.phone, ack).catch(() => ({ ok: false } as { ok: boolean; messageId?: string }));
      if (a.ok) await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
        [msg.phone, a.messageId ?? `sheikha-${id}-ack`, ack]).catch(() => {});
      await new Promise((ok) => setTimeout(ok, 4000));
    }
    // Owner, 8 Dec: the cards already show the packages; a reply that lists them again is too long → short question.
    let finalReply = reply ? tidyReplyStart(noKidsCount(noTeamCheck(arabicOnly(reply)))) : reply;
    // Owner, 8 Dec («كل شوي تقولها do you want… وتعيد لها نفس الأشياء»): the «shall I confirm?» question goes once.
    // Owner, 9 Dec («لازم ما نصر عليهم»): once a week per chat, not once a day.
    if (finalReply && CONFIRM_ASK.test(finalReply)) {
      const asked = await pool.query<{ body: string }>(`SELECT body FROM whatsapp_messages WHERE right(phone,9) = $1 AND direction = 'out' AND created_at > now() - interval '7 days'`, [tail9(msg.phone)]).catch(() => ({ rows: [] as { body: string }[] }));
      if (asked.rows.some((m) => CONFIRM_ASK.test(m.body ?? ''))) finalReply = dropConfirmAsk(finalReply);
    }
    // Owner, 9 Dec (+971 55 939 0048 got «If any of the packages caught your eye» 3 times while asking what is
    // included and picking packages): the short line never goes twice in a day; a question gets a direct answer.
    const shortSent = (await pool.query(`SELECT 1 FROM whatsapp_messages WHERE right(phone,9) = $1 AND direction = 'out' AND created_at > now() - interval '24 hours'
        AND (body LIKE '%إذا عجبج أي شي من الباقات خبريني%' OR body ILIKE '%If any of the packages caught your eye%') LIMIT 1`, [tail9(msg.phone)]).catch(() => ({ rowCount: 0 }))).rowCount;
    // Review 11 Dec (…8967): «كم بيكون التوتل» keeps her own answer with the total.
    // Review 12 Dec (finding 27): «I cant understand ur package its in arabic» / «In English» keeps her full answer.
    if (reply && !asksTotal(msg.text ?? '') && !LANG_ASK_RE.test(askText) && (!shortSent || DIRECT_Q_RE.test(msg.text ?? '')) && packagesRepeated(reply)) {
      const cards = r0.photos || (await pool.query(`SELECT 1 FROM whatsapp_messages WHERE right(phone,9) = $1 AND direction = 'out' AND created_at > now() - interval '7 days'
          AND (body = '[photo]' OR body LIKE '%باقات مختلفة%' OR body LIKE '%هذي الباقات المتوفرة%' OR body ILIKE '%different packages%') LIMIT 1`, [tail9(msg.phone)]).catch(() => ({ rowCount: 0 }))).rowCount;
      // Owner, 9 Dec («لما تسألها سؤال صريح… تجاوب، حتى لو تسأل مرة ثانية»): a direct question gets the direct
      // answer (the price depends on the package, the 3 cards above), every time; only a non-question gets the open line.
      if (cards) finalReply = DIRECT_Q_RE.test(msg.text ?? '') ? priceDependsAnswer(arabic) : shortPackagesQuestion(arabic, /صباح الخير|good morning/i.test(reply));
    }
    // Audit 11 Dec (…1772: «وصلنا الدفع» 28 minutes before any order existed): never confirm a payment we can't see.
    if (finalReply) {
      const paid = await paidClaimCheck(msg.phone, finalReply, arabic);
      if (paid) {
        finalReply = paid;
        const sh = await import('./sheikha.js');
        // Review 11 Dec (…0020: «She says she paid» twice in 3 minutes): one payment alert per customer per 30 minutes.
        if (!(await recentMarshaAlert(tail9(msg.phone))) && !(await recentPaymentFor(msg.phone))) await briefMarsha(`💳 She says she paid, but I can't see a paid order yet. Please check the payment\n🔸 ${sh.tapNumber(String(msg.phone))}\n🔸 She wrote: «${String(msg.text ?? '').replace(/\s+/g, ' ').slice(0, 160)}»`, 'Payment check 💳').catch(() => false);
      }
    }
    if (finalReply) {
      // Owner, 8 Dec: a long message goes as two or three short ones.
      const parts = splitForWhatsApp(finalReply).filter((x) => x.trim());
      for (let i = 0; i < parts.length; i++) {
        if (i) await new Promise((ok) => setTimeout(ok, 1500));
        const r = await sendFrom0777(msg.phone, parts[i]!);
        if (r.ok) {
          await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
            [msg.phone, r.messageId ?? `sheikha-${id}-${i}`, parts[i]]).catch(() => {});
        } else { status = 'send_failed'; error = r.error ?? 'failed'; break; }
      }
    }
    if (escalate && PROPOSAL_RE.test(`${msg.text} ${escalate}`) && (await marshaAway().catch(() => 'night')) === 'always') {
      // Owner, 9 Dec (+971 52 800 9080, a girls sports day for 200 a day over 2 days): a custom event goes to Marsha
      // to prepare a proposal; she sends it to Sheikha, and Sheikha sends it to the customer.
      const sh = await import('./sheikha.js');
      // Owner, 10 Dec («حاطط لنا كأنه باراجراف… لازم يكون في نقاط»): her list stays a list, one point per item.
      const lines = String(msg.text ?? '').split(/\n+/).map((l) => l.replace(/[\u2060]/g, '').trim()).filter(Boolean);
      const numbered = lines.filter((l) => /^(\d+[.)\-]|[-•*])/.test(l));
      const rows = (numbered.length >= 3 ? numbered : lines).map((l) => l.replace(/^(\d+[.)\-]|[-•*])\s*/, '').trim()).filter(Boolean);
      const said = isItemizedRequest(String(msg.text ?? ''))
        ? `She asked for:\n${rows.filter((l) => !/^(hi|hello|hey)\b/i.test(l)).slice(0, 15).map((l) => `   ▫️ ${l.slice(0, 120)}`).join('\n')}`
        : `She wrote: «${String(msg.text ?? '').replace(/\s+/g, ' ').slice(0, 400)}»`;
      const told = await briefMarsha(`📝 Please prepare a proposal for this customer\n🔸 ${sh.tapNumber(String(msg.phone))}\n🔸 ${said}\n🔸 What fits and the price, then send it to me and I'll send her the full list in one message`, 'Proposal needed 📝').catch(() => false);
      if (!told) await (await import('./sheemQuestions.js')).askSheem(String(msg.phone), msg.text, escalate).catch((e) => console.error('[sheikha-customer] ask Sheem failed:', (e as Error).message));
    } else if (escalate && LINK_NEEDED_RE.test(escalate)) {
      // Owner, 10 Dec (+971 52 985 1772 wanted Tabby, got «خليني أشوف وبرد عليج», and nobody made her link): a booking /
      // payment link we can't make ourselves goes to MARSHA right away, in English, with the items and the total, so the
      // customer can book fast. Never a question to Sheem.
      const sh = await import('./sheikha.js');
      const paid = PAID_ALREADY_RE.test(escalate);
      // Audit 11 Dec: the same customer is not alerted again within 30 minutes (Marsha got 3 in 6 minutes).
      // Review 12 Dec (finding 38): no «check her payment» / «make her link» when her payment is already in.
      const p9 = String(msg.phone).replace(/\D/g, '').slice(-9);
      const recent = { rowCount: (await recentMarshaAlert(p9)) || (await recentPaymentFor(msg.phone)) ? 1 : 0 };
      const { generateText } = await import('../integrations/anthropic.js');
      const en = recent.rowCount ? '' : (await generateText({ priority: 'essential', maxTokens: 400, timeoutMs: 30000,
        system: paid
          ? "Rewrite this note for Marsha (Operations Manager, reads English only) as a short WhatsApp request asking her to check whether the customer's payment came in (Ziina / bank / Tabby). Plain English, one fact per line, each line starting with a fitting emoji: what she says she paid (amount, how), for what, and the date if given. No greeting, no Arabic."
          : "Rewrite this note for Marsha (Operations Manager, reads English only) as a short WhatsApp request asking her to make the customer's booking/payment link NOW. Plain English, one fact per line, each line starting with a fitting emoji: what the customer wants (items with their AED prices), the date and emirate if given, the delivery, a «💰 Total: AED …» line (add the prices up), and how she pays (Tabby / Tamara / card) with any Tabby number. Last line: «Send me the link here and I'll pass it to her.» No greeting, no Arabic.",
        prompt: escalate }).catch(() => null))?.trim() ?? '';
      // Audit 11 Dec: Marsha reads English only, so never the raw Arabic note: a fixed English line instead.
      // Review 12 Dec (finding 29): Tabby / Tamara only when she said it herself.
      const fallback = paid ? '🔸 She says she has paid; her message is in her 0777 chat'
        : /تابي|tabby|تمارا|tamara/i.test(msg.text ?? '') ? '🔸 She wants to pay by Tabby / Tamara; the details are in her 0777 chat' : '🔸 The details are in her 0777 chat';
      const body = paid
        ? `💳 She says she paid, please check it came in 🙏\n👤 ${sh.tapNumber(String(msg.phone))}\n${en && !/[\u0600-\u06FF]/.test(en) ? en : fallback}`
        : `🔗 Please make her link now so she can book quickly 🙏\n👤 ${sh.tapNumber(String(msg.phone))}\n${en && !/[\u0600-\u06FF]/.test(en) ? en : fallback}`;
      const told = recent.rowCount ? true : await briefMarsha(body, paid ? 'Payment to check 💳' : 'Link needed now 🔗').catch(() => false);
      if (!told) await (await import('./sheemQuestions.js')).askSheem(String(msg.phone), msg.text, escalate).catch((e) => console.error('[sheikha-customer] ask Sheem failed:', (e as Error).message));
    } else if (escalate) {
      // Owner, 8 Dec: «أي شيء ما عرفت ترد عليه تكتب لي أنا… تقول إن الكاستمر سألتني كذا… شو أرد»: to Sheem,
      // in short lines; at night it waits for 9 AM. Her answer comes back to the customer and is learned.
      await (await import('./sheemQuestions.js')).askSheem(String(msg.phone), msg.text, escalate).catch((e) => console.error('[sheikha-customer] ask Sheem failed:', (e as Error).message));
    }
    // Sweep 12 Dec (1033, 283, 342: reply '' stored as «sent»): when nothing at all went to her (an escalation only,
    // or a reply the guards emptied), the row says so; it is never «sent».
    if (status === 'sent' && !String(finalReply ?? '').trim() && !(r0.photos || r0.themes || r0.catalog || r0.food || r0.themePhotos.length || r0.card)) status = String(reply ?? '').trim() ? 'filtered_empty' : 'no_reply_needed'; // review 12 Dec (finding 17): her answer was emptied by a guard
    await pool.query(`UPDATE ai_customer_replies SET reply=$2, escalation=$3, status=$4, error=$5 WHERE id=$1`, [id, String(finalReply ?? '').trim() ? finalReply : null, escalate || null, status, error]);
  } catch (err) {
    console.error('[sheikha-customer] failed:', (err as Error).message);
  }
}

/**
 * Owner, 29 Nov: «شيخة بس ترد لما مارشا تقول لها ترد». Marsha names a chat; Sheikha replies
 * to that customer's latest message from 0777 and reports exactly what she sent.
 */
export async function replyOnRequest(phone: string, hint = '', opts: { since?: Date | string | null } = {}): Promise<{ ok: boolean; sent?: string; error?: string }> {
  const p9 = tail9(phone);
  const last = await pool.query<{ phone: string; body: string; at: Date }>(
    `SELECT phone, body, created_at at FROM whatsapp_messages WHERE right(phone,9) = $1 AND direction = 'in' AND COALESCE(body,'') <> '' AND COALESCE(line,'0777') = '0777'
      ORDER BY created_at DESC LIMIT 1`, [p9]);
  const m = last.rows[0];
  if (!m) return { ok: false, error: `no customer message found for the number ending ${p9.slice(-4)}` };
  // Review 10 Dec (duplicate / contradicting messages): if we (Sheikha or the team) already wrote to her after her
  // latest message, don't send a second answer. The owner's answer to a question Sheikha held («let me check») still
  // goes; a promise reminder passes `since` (its due time), so only what we sent after that counts.
  const ownerAnswer = /^Sheem \(the owner\) answered/.test(hint);
  if (!ownerAnswer || opts.since) {
    const since = opts.since ? new Date(Math.max(new Date(opts.since).getTime(), new Date(m.at).getTime())) : new Date(m.at);
    const ours = await pool.query(`SELECT 1 FROM whatsapp_messages WHERE right(phone,9) = $1 AND direction = 'out' AND created_at > $2 LIMIT 1`,
      [p9, since]).catch(() => ({ rowCount: 0 }));
    if (ours.rowCount) return { ok: false, error: 'we already replied to her latest message, so I did not send another one' };
  }
  const r = await think(m.phone, hint ? `${m.body}\n\n(Marsha's instruction for this reply: ${hint})` : m.body);
  if (r.who !== 'customer') return { ok: false, error: `this chat looks like a ${r.who}, not a customer, so I did not reply` };
  if (!r.reply) return { ok: false, error: r.escalate ? `I need you first: ${r.escalate}` : 'nothing to reply right now' };
  // The same post-filters as the normal answer (no kids count / age, no «checking with the team», Arabic only,
  // the «shall I confirm?» question at most once a week).
  let reply = noKidsCount(noTeamCheck(arabicOnly(r.reply)));
  if (CONFIRM_ASK.test(reply)) {
    const asked = await pool.query<{ body: string }>(`SELECT body FROM whatsapp_messages WHERE right(phone,9) = $1 AND direction = 'out' AND created_at > now() - interval '7 days'`, [p9]).catch(() => ({ rows: [] as { body: string }[] }));
    if (asked.rows.some((x) => CONFIRM_ASK.test(x.body ?? ''))) reply = dropConfirmAsk(reply);
  }
  if (!reply.trim()) return { ok: false, error: 'nothing to reply right now' };
  // Audit 11 Dec: the same weekday guard as the normal answer (owner, 8 Dec, Akbota).
  const wrongDay = await (await import('./weekdayGuard.js')).weekdayMismatch(m.phone, reply).catch(() => null);
  if (wrongDay) return { ok: false, error: `the day is wrong (${wrongDay}), so I did not send it. Draft: ${reply}`.slice(0, 900) };
  const { sendFrom0777 } = await import('../integrations/d360.js');
  const s = await sendFrom0777(m.phone, reply);
  if (!s.ok) return { ok: false, error: `sending failed: ${s.error}` };
  await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
    [m.phone, s.messageId ?? `sheikha-${Date.now()}`, reply]).catch(() => {});
  return { ok: true, sent: reply };
}

/**
 * Night review 9 Dec: on 8 Dec between 09:40 and 13:26 the AI failed 18 times and each of those customers was
 * left without an answer (the row said 'ai_failed', so this sweep counted it as handled). A failed answer is
 * tried again 10 minutes later, at most 3 times, still only while it is her latest message and nobody replied.
 */
export const AI_RETRY_MAX = 3;
export async function failedAnswerToRetry(inboundId: string): Promise<boolean> {
  const f = await pool.query(`SELECT 1 FROM ai_customer_replies WHERE inbound_id = $1 AND status = 'ai_failed' AND created_at < now() - interval '10 minutes'`, [inboundId]).catch(() => ({ rowCount: 0 }));
  if (!f.rowCount) return false;
  await pool.query(`CREATE TABLE IF NOT EXISTS app_kv (k TEXT PRIMARY KEY)`).catch(() => {});
  const tries = await pool.query<{ n: number }>(`SELECT count(*)::int n FROM app_kv WHERE k LIKE $1`, [`sheikha_ai_retry:${inboundId}:%`]).catch(() => ({ rows: [{ n: AI_RETRY_MAX }] }));
  const n = Number(tries.rows[0]?.n ?? AI_RETRY_MAX);
  if (n >= AI_RETRY_MAX) return false;
  await pool.query(`INSERT INTO app_kv (k) VALUES ($1) ON CONFLICT DO NOTHING`, [`sheikha_ai_retry:${inboundId}:${n + 1}`]).catch(() => {});
  return true;
}

/**
 * Night review 9 Dec: during the 8 Dec AI outage Marsha got «Sheikha could not answer» once per customer
 * MESSAGE (~11 in 3 hours), and the later hourly cap still repeats every hour of a long outage. Now:
 * - an outage window lasts while failures keep coming less than an hour apart;
 * - each customer is named to Marsha once per window (retries and her next messages stay silent);
 * - after the first few customers, one summary line instead («N customers have written since …»),
 *   repeated at most every 2 hours while the outage lasts.
 * Returns the message for Marsha, or null when nothing should go.
 */
export const OUTAGE_GAP_MINUTES = 60;
export const OUTAGE_SINGLE_ALERTS = 3;
export const OUTAGE_SUMMARY_EVERY_HOURS = 2;
export async function aiOutageNotice(phone: string, text: string): Promise<string | null> {
  const p9 = tail9(phone);
  const client = await pool.connect();
  let startMs = 0;
  let n = 0;
  let firstForHer = false;
  let summary = false;
  try {
    await client.query('BEGIN');
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('sheikha_ai_outage'))`);
    const prev = await client.query<{ v: Date }>(`SELECT v FROM app_kv WHERE k = 'sheikha_ai_outage:last'`);
    const prevAt = prev.rows[0]?.v ? new Date(prev.rows[0].v).getTime() : 0;
    const same = prevAt > 0 && Date.now() - prevAt <= OUTAGE_GAP_MINUTES * 60_000;
    const start = await client.query<{ v: Date }>(`INSERT INTO app_kv (k, v) VALUES ('sheikha_ai_outage:start', now())
        ON CONFLICT (k) DO UPDATE SET v = CASE WHEN $1 THEN app_kv.v ELSE now() END RETURNING v`, [same]);
    await client.query(`INSERT INTO app_kv (k, v) VALUES ('sheikha_ai_outage:last', now()) ON CONFLICT (k) DO UPDATE SET v = now()`);
    startMs = new Date(start.rows[0]!.v).getTime();
    const tag = `sheikha_ai_outage:${startMs}`;
    firstForHer = Boolean((await client.query(`INSERT INTO app_kv (k) VALUES ($1) ON CONFLICT DO NOTHING RETURNING k`, [`${tag}:c:${p9}`])).rowCount);
    if (firstForHer) {
      n = Number((await client.query<{ n: number }>(`SELECT count(*)::int n FROM app_kv WHERE k LIKE $1`, [`${tag}:c:%`])).rows[0]?.n ?? 1);
      if (n > OUTAGE_SINGLE_ALERTS) {
        const slot = Math.floor((Date.now() - startMs) / (OUTAGE_SUMMARY_EVERY_HOURS * 3600_000));
        summary = Boolean((await client.query(`INSERT INTO app_kv (k) VALUES ($1) ON CONFLICT DO NOTHING RETURNING k`, [`${tag}:summary:${slot}`])).rowCount);
      }
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { client.release(); }
  if (!firstForHer) return null;
  const { tapNumber } = await import('./sheikha.js');
  const said = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 160);
  if (n <= 1) return `⚠️ Sheikha can't answer customers right now (AI error, maybe the credit)\n🔸 Please answer 0777 yourself for now\n🔸 Waiting: ${tapNumber(phone)}\n🔸 She wrote: «${said}»`;
  if (n <= OUTAGE_SINGLE_ALERTS) return `⚠️ Another customer is waiting, Sheikha still can't answer\n🔸 ${tapNumber(phone)}\n🔸 She wrote: «${said}»`;
  if (!summary) return null;
  // Audit 11 Dec: 12-hour time for Marsha («since 6:40 PM», not «since 18:40»).
  const since = new Date(startMs).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Dubai' });
  return `⚠️ Sheikha still can't answer: ${n} customers have written since ${since}. Please go through the 0777 chats.`;
}

/**
 * Owner, 7 Dec («إجازة + الليل + التأخير»): a customer whose latest message (last 3 hours) got no reply
 * from us gets Sheikha's answer. Only real customers, only their latest message, once (plus the AI-failure
 * retries). Since the owner's 8 Dec «طول الوقت» there is no 30-minute daytime wait: marshaAway() is never
 * «Marsha is on», so that branch was dead and is gone; the behaviour is unchanged.
 *
 * Night review 9 Dec: each answer is a full AI call (seconds to a minute), and up to 5 ran inside the sweep
 * ahead of other steps. The sweep now runs this last (reconcile.ts), and it stops starting new answers
 * once LATE_SWEEP_BUDGET_MS has passed; the rest are picked up on the next sweep.
 */
export const LATE_SWEEP_MAX = 5;
export const LATE_SWEEP_BUDGET_MS = 60_000;
let lateBusy = false;
export async function sweepLateCustomers(opts: {
  budgetMs?: number;
  answer?: (msg: InboundMessage, o: { late: boolean }) => Promise<void>;
} = {}): Promise<number> {
  if (lateBusy || (await customerMode()) !== 'away') return 0;
  const budgetMs = opts.budgetMs ?? LATE_SWEEP_BUDGET_MS;
  const answer = opts.answer ?? sheikhaCustomerInbound;
  const t0 = Date.now();
  lateBusy = true;
  let n = 0;
  try {
    await ensure();
    const r = await pool.query<{ phone: string; wa_message_id: string; body: string }>(`
      SELECT DISTINCT ON (right(w.phone,9)) w.phone, w.wa_message_id, w.body
        FROM whatsapp_messages w
       WHERE w.direction = 'in' AND w.line = '0777' AND COALESCE(btrim(w.body),'') <> '' AND w.wa_message_id IS NOT NULL
         AND w.created_at > now() - interval '3 hours'
       ORDER BY right(w.phone,9), w.created_at DESC, w.id DESC`);
    // Her LATEST message decides (audit 8 Dec: an older one was answered while a newer one waited).
    for (const m of r.rows) {
      if (n >= LATE_SWEEP_MAX || Date.now() - t0 >= budgetMs) break; // a few per tick, within the time cap
      const replied = await pool.query(`SELECT 1 FROM whatsapp_messages o, (SELECT created_at FROM whatsapp_messages WHERE wa_message_id = $2) w
          WHERE right(o.phone,9) = $1 AND o.direction = 'out' AND o.created_at > w.created_at AND ${AUTO_GREETING_SQL} LIMIT 1`, [tail9(m.phone), m.wa_message_id]);
      if (replied.rowCount) continue;
      const { isAckOnly } = await import('./sheikhaWatch.js');
      if (isAckOnly(m.body)) continue;
      if (await isInternal(m.phone)) continue;
      const retry = await failedAnswerToRetry(m.wa_message_id);
      const seen = await pool.query(`SELECT 1 FROM ai_customer_replies WHERE inbound_id = $1 AND NOT (status = 'thinking' AND created_at < now() - interval '15 minutes')`, [m.wa_message_id]);
      if (seen.rowCount && !retry) continue;
      n++;
      // Stale 'thinking' rows (a restart mid-answer) are retried, and so is an answer the AI failed (see failedAnswerToRetry).
      await pool.query(`DELETE FROM ai_customer_replies WHERE inbound_id = $1 AND ((status = 'thinking' AND created_at < now() - interval '15 minutes') OR ($2 AND status = 'ai_failed'))`, [m.wa_message_id, retry]).catch(() => {});
      await answer({ phone: m.phone, name: null, messageId: m.wa_message_id, text: m.body, timestamp: new Date() } as InboundMessage, { late: true });
    }
  } catch (e) { console.error('[sheikha-late] failed:', (e as Error).message); }
  finally { lateBusy = false; }
  return n;
}

/** Owner, 7 Dec: Sheikha's customer questions go straight to Sheem on Marsha's day off (not overnight). */
export async function sendToSheem(text: string): Promise<boolean> {
  // Review 12 Dec (finding 20): every caller of this is for the OWNER alone (the nightly lessons she approves with
  // «OK», her private supplier replies, the meeting copy, the learning summary). Owner rules 11 Dec: anything for the
  // owner goes through Shamma on Shamma's own number (never 0777, never Marsha). Customer questions go to Marsha
  // through askMarshaCustomerQuestion. False at night (9 AM-11 PM only) or when WhatsApp refuses: the caller keeps it.
  const { sendOwner } = await import('./ownerTasks.js');
  return sendOwner('🌸 شمّا', text.slice(0, 1500)).catch(() => false);
}

/** Owner, 11 Dec («إذا كاستمر عندها سؤال لازم تطرشه لمارشا، ما تطرش لي أنا»): customer questions go to Marsha, in English. */
export async function askMarshaCustomerQuestion(text: string): Promise<boolean> {
  const en = await (await import('./sheemQuestions.js')).englishFor0777(text);
  return briefMarsha(en, 'Customer question ❓');
}


/**
 * Owner, 10 Dec (+971 52 101 0601: Sheem answered at 7:49 PM, the customer asked something new at 7:52 PM and nobody
 * replied): Sheikha stays out while the team is answering, but when the customer's newest message is still unanswered
 * 20 minutes later (no staff reply after it), she answers it herself.
 */
// Audit 11 Dec: the lookback covers the night (12 hours from 22:00 to 09:30 + margin), so a customer paused after
// about 9:40 PM is picked up by the 9:30 AM run instead of dropping out of a 3-hour lookback for good.
export async function sweepPausedHuman(): Promise<number> {
  const h = new Date(Date.now() + 4 * 3600 * 1000);
  const hm = h.getUTCHours() * 60 + h.getUTCMinutes();
  if (hm < 9 * 60 + 30 || hm >= 22 * 60) return 0;
  const { rows } = await pool.query<{ inbound_id: string; phone: string; body: string }>(`
    SELECT r.inbound_id, w.phone, w.body FROM ai_customer_replies r JOIN whatsapp_messages w ON w.wa_message_id = r.inbound_id AND w.direction = 'in'
     WHERE r.status = 'paused_human' AND r.created_at < now() - interval '20 minutes' AND r.created_at > now() - interval '14 hours'
       AND NOT EXISTS (SELECT 1 FROM whatsapp_messages n WHERE right(n.phone,9) = right(w.phone,9) AND n.direction = 'in' AND n.created_at > w.created_at)
       AND NOT EXISTS (SELECT 1 FROM whatsapp_messages o WHERE right(o.phone,9) = right(w.phone,9) AND o.direction = 'out' AND o.created_at > w.created_at)
     ORDER BY r.created_at LIMIT 3`).catch(() => ({ rows: [] as { inbound_id: string; phone: string; body: string }[] }));
  let n = 0;
  for (const m of rows) {
    await pool.query(`DELETE FROM ai_customer_replies WHERE inbound_id = $1 AND status = 'paused_human'`, [m.inbound_id]).catch(() => {});
    await sheikhaCustomerInbound({ phone: m.phone, name: null, messageId: m.inbound_id, text: m.body, timestamp: new Date() } as any, { late: true, resume: true }).catch((e) => console.error('[sheikha-customer] resume failed:', (e as Error).message));
    n++;
  }
  return n;
}
